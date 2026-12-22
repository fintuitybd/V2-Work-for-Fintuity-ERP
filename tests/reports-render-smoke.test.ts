import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider, createDemoMe } from '../src/auth/AuthContext';
import { VaultProvider } from '../src/context/VaultContext';
import { AppPreferencesProvider } from '../src/preferences/AppPreferences';
import { formatPoisha } from '../src/core/money';
import type { Challan, CommercialDoc, VdsCertificate } from '../src/core/types';
import ReportsPage from '../src/pages/reports/ReportsPage';
import { statementEvidenceDates } from '../src/pages/reports/reportFormat';
import { ReportPrintPreviewSheet } from '../src/pages/reports/ReportPrintModal';
import VatMushakRegistersPanel from '../src/pages/reports/VatMushakRegistersPanel';
import CorporateTaxItaPanel from '../src/pages/reports/CorporateTaxItaPanel';
import { WithholdingReturnPage } from '../src/pages/reports/WithholdingReturnPage';
import { StatutoryPrintModal, computeMushak91PrintSummary } from '../src/components/signature/StatutoryPrintModal';
import type { MeResponse } from '../src/auth/types';
import type {
  CorporateTaxScheduleDto,
  ItaSection30AuditDto,
  ProfitAndLossReport,
  VatReturnDraft,
  WithholdingReturn,
} from '../src/reports/api';

const DemoAuthProvider = AuthProvider as ComponentType<{
  demoModeOverride?: boolean;
  initialMe?: MeResponse;
  children?: ReactNode;
}>;
const DemoVaultProvider = VaultProvider as ComponentType<{ demoMode: boolean; children?: ReactNode }>;

function moneyFor(locale: 'en-BD' | 'bn-BD') {
  return (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) =>
    formatPoisha(poisha, {
      locale,
      grouping: 'LAKH_CRORE',
      showSymbol: options?.symbol !== false,
      showSign: Boolean(options?.sign && poisha > 0n),
    });
}

function Harness({ children }: { children?: ReactNode }) {
  return createElement(
    DemoAuthProvider,
    { demoModeOverride: true, initialMe: createDemoMe() },
    createElement(
      DemoVaultProvider,
      { demoMode: true },
      createElement(AppPreferencesProvider, {
        applyDocument: false,
        children: createElement(MemoryRouter, null, children ?? createElement(ReportsPage)),
      }),
    ),
  );
}

function makeVatReturnDraft(): VatReturnDraft {
  return {
    reportKey: 'VAT_RETURN_DRAFT',
    titleEn: 'Internal VAT return draft (November 2026)',
    titleBn: 'অভ্যন্তরীণ ভ্যাট রিটার্ন খসড়া (নভেম্বর ২০২৬)',
    scope: {
      companyId: 'comp-1',
      companyName: 'Apex Knitwear Ltd.',
      companyBin: '1234567890123',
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
      asOf: '2026-11-30',
      comparativeFrom: null,
      comparativeTo: null,
      comparativeAsOf: null,
      comparativeLabelEn: null,
      comparativeLabelBn: null,
    },
    basis: 'POSTED_DOCUMENTS_AND_JOURNALS',
    reviewStatus: 'PENDING_ACCOUNTANT_REVIEW',
    template: {
      key: 'vatReturn',
      version: '1.0',
      reviewStatus: 'PENDING_ACCOUNTANT_REVIEW',
      source: 'NBR Mushak 9.1',
      labelEn: 'Mushak 9.1 VAT Return',
      labelBn: 'মূসক ৯.১ ভ্যাট রিটার্ন',
      filingClaim: false,
    },
    checks: [],
    canExport: true,
    generatedAt: '2026-11-30T12:00:00Z',
    filing: {
      status: 'DRAFT',
      canFile: false,
      watermark: 'DRAFT — NOT FILED',
      filingClaim: 'NONE',
    },
    parts: [
      {
        part: 5,
        titleEn: 'Part 5: Increasing Adjustments (Notes 24–28)',
        titleBn: 'অংশ-৫: বৃদ্ধিকারী সমন্বয় (নোট ২৪–২৮)',
        totalPoisha: '3500',
        rows: [
          {
            labelEn: 'Note 24: VDS withheld as withholding entity',
            labelBn: 'নোট ২৪: উৎসে কর্তনকারী সত্তা কর্তৃক কর্তিত ভিডিএস',
            amountPoisha: '0',
            note: null,
          },
          {
            labelEn: 'Note 26–27: Non-banking payment, Debit Note (6.8) & Abnormal Wastage VAT clawback',
            labelBn: 'নোট ২৬–২৭: ব্যাংকিং চ্যানেল বহির্ভূত, ডেবিট নোট (৬.৮) ও অস্বাভাবিক অপচয় ভ্যাট সমন্বয়',
            amountPoisha: '3500',
            note: 'Includes 30.00 BDT Mushak 6.8 debit note VAT clawback. Includes 5.00 BDT Mushak 4.3 abnormal wastage (>10%) VAT clawback.',
          },
        ],
      },
      {
        part: 10,
        titleEn: 'Part 10: Closing Balance (Notes 65–66)',
        titleBn: 'অংশ-১০: সমাপনী জের (নোট ৬৫–৬৬)',
        totalPoisha: '5000',
        rows: [
          {
            labelEn: 'Note 65: Closing VAT balance carried forward',
            labelBn: 'নোট ৬৫: সমাপনী ভ্যাট জের (পরবর্তী মেয়াদে স্থানান্তরযোগ্য)',
            amountPoisha: '5000',
            note: null,
          },
        ],
      },
    ],
    totals: {
      outputVatPoisha: '7500',
      inputVatClaimablePoisha: '12000',
      inputVatDisallowedPoisha: '0',
      creditNoteVatPoisha: '0',
      vdsWithheldPoisha: '0',
      tdsWithheldPoisha: '0',
      netPayablePoisha: '0',
      excessInputCarriedForwardPoisha: '5000',
    },
    glProof: {
      outputVatAccountId: 'acc-2120',
      outputVatAccountCode: '2120',
      outputVatGlPoisha: '7500',
      outputVatRegisterPoisha: '7500',
      outputVatDifferencePoisha: '0',
      inputVatAccountId: 'acc-1140',
      inputVatAccountCode: '1140',
      inputVatGlPoisha: '12000',
      inputVatRegisterPoisha: '12000',
      inputVatDifferencePoisha: '0',
      mappingSource: 'CONTROL_ACCOUNT',
    },
    zeroVariance: true,
    exceptions: [],
  };
}

function makeCorporateTaxAudit(): ItaSection30AuditDto {
  return {
    companyId: 'comp-1',
    from: '2026-07-01',
    to: '2027-06-30',
    cashOver50kPoisha: '0',
    unverifiedPsrExpensePoisha: '0',
    unverifiedVdsExpensePoisha: '0',
    bookDepreciationPoisha: '100000',
    taxDepreciation3rdSchedulePoisha: '120000',
    aitSettledPoisha: '400000',
    violations: {
      cashBillCount: 0,
      cashPaymentCount: 0,
      pettyCashVoucherCount: 0,
      unverifiedPsrBillCount: 0,
      unverifiedVdsBillCount: 0,
    },
  };
}

function makeCorporateTaxSchedule(
  bindingBasis: CorporateTaxScheduleDto['section163MinimumTax']['bindingBasis'],
): CorporateTaxScheduleDto {
  if (bindingBasis === 'REGULAR_TAX') {
    return {
      companyId: 'comp-1',
      from: '2026-07-01',
      to: '2027-06-30',
      corporateTaxRateBps: 2750,
      accountingProfitBeforeTaxPoisha: '20000000',
      accountingProfitBeforeTaxBdt: '2,00,000.00',
      grossReceiptsPoisha: '200000000',
      grossReceiptsBdt: '20,00,000.00',
      section55AddBacks: {
        cashPaymentsOver50kPoisha: '0',
        excessPerquisitesPoisha: '0',
        excessEntertainmentPoisha: '0',
        otherInadmissiblePoisha: '0',
        totalAddBacksPoisha: '0',
        totalAddBacksBdt: '0.00',
      },
      depreciationTiming: {
        accountingDepreciationPoisha: '100000',
        thirdScheduleTaxDepreciationPoisha: '120000',
        netDepreciationAdjustmentPoisha: '-20000',
        accountingPpeCarryingPoisha: '900000',
        taxBasePpePoisha: '880000',
        taxableTemporaryDifferencePoisha: '20000',
        deferredTaxLiabilityPoisha: '5500',
        deferredTaxLiabilityBdt: '55.00',
      },
      taxableIncomePoisha: '19980000',
      taxableIncomeBdt: '1,99,800.00',
      regularCorporateTaxPoisha: '5494500',
      regularCorporateTaxBdt: '54,945.00',
      section163MinimumTax: {
        turnoverTaxRateBps: 60,
        turnoverTaxPoisha: '0',
        turnoverTaxBdt: '0.00',
        aitSettledFloorPoisha: '200000',
        aitSettledFloorBdt: '2,000.00',
        minimumTaxFloorPoisha: '200000',
        minimumTaxFloorBdt: '2,000.00',
        minimumTaxBinding: false,
        bindingBasis: 'REGULAR_TAX',
      },
      applicableCorporateTaxPoisha: '5494500',
      applicableCorporateTaxBdt: '54,945.00',
      taxCredits: {
        aitPaidUnderSection154Poisha: '100000',
        tdsDeductedByCustomersPoisha: '150000',
        importAitPoisha: '50000',
        totalAitAndTdsCreditPoisha: '300000',
        totalAitAndTdsCreditBdt: '3,000.00',
      },
      netTaxPayablePoisha: '5194500',
      netTaxPayableBdt: '51,945.00',
    };
  }

  if (bindingBasis === 'SECTION_163_AIT_FLOOR') {
    return {
      companyId: 'comp-1',
      from: '2026-07-01',
      to: '2027-06-30',
      corporateTaxRateBps: 2500,
      accountingProfitBeforeTaxPoisha: '400000',
      accountingProfitBeforeTaxBdt: '4,000.00',
      grossReceiptsPoisha: '2000000000',
      grossReceiptsBdt: '2,00,00,000.00',
      section55AddBacks: {
        cashPaymentsOver50kPoisha: '0',
        excessPerquisitesPoisha: '0',
        excessEntertainmentPoisha: '0',
        otherInadmissiblePoisha: '0',
        totalAddBacksPoisha: '0',
        totalAddBacksBdt: '0.00',
      },
      depreciationTiming: {
        accountingDepreciationPoisha: '0',
        thirdScheduleTaxDepreciationPoisha: '0',
        netDepreciationAdjustmentPoisha: '0',
        accountingPpeCarryingPoisha: '0',
        taxBasePpePoisha: '0',
        taxableTemporaryDifferencePoisha: '0',
        deferredTaxLiabilityPoisha: '0',
        deferredTaxLiabilityBdt: '0.00',
      },
      taxableIncomePoisha: '400000',
      taxableIncomeBdt: '4,000.00',
      regularCorporateTaxPoisha: '100000',
      regularCorporateTaxBdt: '1,000.00',
      section163MinimumTax: {
        turnoverTaxRateBps: 60,
        turnoverTaxPoisha: '0',
        turnoverTaxBdt: '0.00',
        aitSettledFloorPoisha: '300000',
        aitSettledFloorBdt: '3,000.00',
        minimumTaxFloorPoisha: '300000',
        minimumTaxFloorBdt: '3,000.00',
        minimumTaxBinding: true,
        bindingBasis: 'SECTION_163_AIT_FLOOR',
      },
      applicableCorporateTaxPoisha: '300000',
      applicableCorporateTaxBdt: '3,000.00',
      taxCredits: {
        aitPaidUnderSection154Poisha: '100000',
        tdsDeductedByCustomersPoisha: '250000',
        importAitPoisha: '50000',
        totalAitAndTdsCreditPoisha: '400000',
        totalAitAndTdsCreditBdt: '4,000.00',
      },
      netTaxPayablePoisha: '-100000',
      netTaxPayableBdt: '-1,000.00',
    };
  }

  return {
    companyId: 'comp-1',
    from: '2026-07-01',
    to: '2027-06-30',
    corporateTaxRateBps: 2750,
    accountingProfitBeforeTaxPoisha: '10000000',
    accountingProfitBeforeTaxBdt: '1,00,000.00',
    grossReceiptsPoisha: '4000000000',
    grossReceiptsBdt: '4,00,00,000.00',
    section55AddBacks: {
      cashPaymentsOver50kPoisha: '0',
      excessPerquisitesPoisha: '0',
      excessEntertainmentPoisha: '0',
      otherInadmissiblePoisha: '0',
      totalAddBacksPoisha: '0',
      totalAddBacksBdt: '0.00',
    },
    depreciationTiming: {
      accountingDepreciationPoisha: '0',
      thirdScheduleTaxDepreciationPoisha: '0',
      netDepreciationAdjustmentPoisha: '0',
      accountingPpeCarryingPoisha: '0',
      taxBasePpePoisha: '0',
      taxableTemporaryDifferencePoisha: '0',
      deferredTaxLiabilityPoisha: '0',
      deferredTaxLiabilityBdt: '0.00',
    },
    taxableIncomePoisha: '10000000',
    taxableIncomeBdt: '1,00,000.00',
    regularCorporateTaxPoisha: '2750000',
    regularCorporateTaxBdt: '27,500.00',
    section163MinimumTax: {
      turnoverTaxRateBps: 60,
      turnoverTaxPoisha: '24000000',
      turnoverTaxBdt: '2,40,000.00',
      aitSettledFloorPoisha: '5000000',
      aitSettledFloorBdt: '50,000.00',
      minimumTaxFloorPoisha: '24000000',
      minimumTaxFloorBdt: '2,40,000.00',
      minimumTaxBinding: true,
      bindingBasis: 'SECTION_163_TURNOVER_TAX',
    },
    applicableCorporateTaxPoisha: '24000000',
    applicableCorporateTaxBdt: '2,40,000.00',
    taxCredits: {
      aitPaidUnderSection154Poisha: '0',
      tdsDeductedByCustomersPoisha: '5000000',
      importAitPoisha: '0',
      totalAitAndTdsCreditPoisha: '5000000',
      totalAitAndTdsCreditBdt: '50,000.00',
    },
    netTaxPayablePoisha: '19000000',
    netTaxPayableBdt: '1,90,000.00',
  };
}

function makeWithholdingReturn(): WithholdingReturn {
  return {
    id: 'ret-177-1',
    companyId: 'comp-1',
    taxYear: '2026-2027',
    taxPeriod: '2026-12',
    status: 'DRAFT',
    totalDeductedPoisha: '262250',
    totalDeductedBdt: '2,622.50',
    totalDepositedPoisha: '250000',
    totalDepositedBdt: '2,500.00',
    anomalyCount: 3,
    schedulesSummary: {
      SCHEDULE_A: {
        count: 3,
        basePoisha: '4750000',
        baseBdt: '47,500.00',
        tdsPoisha: '250000',
        tdsBdt: '2,500.00',
        anomalyCount: 1,
      },
      SCHEDULE_B: {
        count: 1,
        basePoisha: '50000',
        baseBdt: '500.00',
        tdsPoisha: '2250',
        tdsBdt: '22.50',
        anomalyCount: 1,
      },
      SCHEDULE_C: {
        count: 1,
        basePoisha: '100000',
        baseBdt: '1,000.00',
        tdsPoisha: '5000',
        tdsBdt: '50.00',
        anomalyCount: 1,
      },
      SCHEDULE_D: {
        count: 1,
        basePoisha: '50000',
        baseBdt: '500.00',
        tdsPoisha: '5000',
        tdsBdt: '50.00',
        anomalyCount: 1,
      },
    },
    lines: [
      {
        id: 'sal-split-1',
        schedule: 'SCHEDULE_A',
        sectionCode: 'SEC_86',
        partyId: null,
        partyName: 'Karim Rahman',
        partyTin: '123456789012',
        grossPaymentPoisha: '3000000',
        grossPaymentBdt: '30,000.00',
        taxableBasePoisha: '2850000',
        taxableBaseBdt: '28,500.00',
        rateBps: 500,
        tdsAmountPoisha: '150000',
        tdsAmountBdt: '1,500.00',
        penaltyApplied: false,
        challanNumber: 'TC-SAL-01',
        challanDate: '2026-12-10',
        economicCode: '1/1141/0010/0112',
        anomalies: [],
        liabilityId: 'payroll-run-1',
      },
      {
        id: 'sal-split-1', // intentional shared id across split challan slices to test React key stability
        schedule: 'SCHEDULE_A',
        sectionCode: 'SEC_86',
        partyId: null,
        partyName: 'Karim Rahman',
        partyTin: '123456789012',
        grossPaymentPoisha: '1600000',
        grossPaymentBdt: '16,000.00',
        taxableBasePoisha: '1520000',
        taxableBaseBdt: '15,200.00',
        rateBps: 500,
        tdsAmountPoisha: '80000',
        tdsAmountBdt: '800.00',
        penaltyApplied: false,
        challanNumber: 'TC-SAL-02',
        challanDate: '2026-12-12',
        economicCode: '1/1141/0010/0112',
        anomalies: [],
        liabilityId: 'payroll-run-1',
      },
      {
        id: 'sal-split-1',
        schedule: 'SCHEDULE_A',
        sectionCode: 'SEC_86',
        partyId: null,
        partyName: 'Karim Rahman',
        partyTin: '123456789012',
        grossPaymentPoisha: '400000',
        grossPaymentBdt: '4,000.00',
        taxableBasePoisha: '380000',
        taxableBaseBdt: '3,800.00',
        rateBps: 500,
        tdsAmountPoisha: '20000',
        tdsAmountBdt: '200.00',
        penaltyApplied: false,
        challanNumber: null,
        challanDate: null,
        economicCode: '1/1141/0010/0112',
        anomalies: ['UNDEPOSITED_TDS'],
        liabilityId: 'payroll-run-1',
      },
      {
        id: 'pur-partial-1',
        schedule: 'SCHEDULE_B',
        sectionCode: 'SEC_89',
        partyId: 'sup-1',
        partyName: 'Padma Traders',
        partyTin: '234567890123',
        grossPaymentPoisha: '57500',
        grossPaymentBdt: '575.00',
        taxableBasePoisha: '50000',
        taxableBaseBdt: '500.00',
        rateBps: 450,
        tdsAmountPoisha: '2250',
        tdsAmountBdt: '22.50',
        penaltyApplied: false,
        challanNumber: null,
        challanDate: null,
        economicCode: '1/1141/0010/0111',
        anomalies: ['UNDEPOSITED_TDS'],
        liabilityId: 'liab-b-1',
      },
      {
        id: 'rent-1',
        schedule: 'SCHEDULE_C',
        sectionCode: 'SEC_109',
        partyId: 'landlord-1',
        partyName: 'Dhaka Estates',
        partyTin: null,
        grossPaymentPoisha: '100000',
        grossPaymentBdt: '1,000.00',
        taxableBasePoisha: '100000',
        taxableBaseBdt: '1,000.00',
        rateBps: 750,
        tdsAmountPoisha: '5000',
        tdsAmountBdt: '50.00',
        penaltyApplied: true,
        challanNumber: 'TC-RENT-01',
        challanDate: '2027-01-10',
        economicCode: '1/1141/0010/0111',
        anomalies: ['MISSING_ETIN'],
        liabilityId: 'liab-c-1',
      },
      {
        id: 'prof-1',
        schedule: 'SCHEDULE_D',
        sectionCode: 'SEC_90',
        partyId: 'adv-1',
        partyName: 'Rahman & Associates',
        partyTin: '345678901234',
        grossPaymentPoisha: '50000',
        grossPaymentBdt: '500.00',
        taxableBasePoisha: '50000',
        taxableBaseBdt: '500.00',
        rateBps: 1000,
        tdsAmountPoisha: '5000',
        tdsAmountBdt: '50.00',
        penaltyApplied: false,
        challanNumber: 'TC-PROF-01',
        challanDate: '2027-01-22',
        economicCode: '1/1141/0010/0111',
        anomalies: ['LATE_CHALLAN_DEPOSIT'],
        liabilityId: 'liab-d-1',
      },
    ],
    submittedAt: null,
    submittedBy: null,
    createdAt: '2026-12-31T00:00:00Z',
    updatedAt: '2026-12-31T00:00:00Z',
  };
}

describe('reports screen render smoke', () => {
  it('keeps range evidence within the selected dates and traces as-of balances cumulatively', () => {
    const december = { from: '2026-12-01', to: '2026-12-31', asOf: '2026-12-31' };
    expect(statementEvidenceDates(december)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(statementEvidenceDates(december, 'opening')).toEqual({ from: '0001-01-01', to: '2026-11-30' });
    expect(statementEvidenceDates({ from: null, to: null, asOf: '2026-12-31' })).toEqual({
      from: '0001-01-01',
      to: '2026-12-31',
    });
  });

  it('renders the reports shell with the unaudited/management-accounts status', () => {
    const html = renderToString(createElement(Harness));
    expect(html.length).toBeGreaterThan(1000);
    expect(html).toContain('Reports, VAT registers and financial statements');
    expect(html).toContain('Management accounts — unaudited');
    expect(html).not.toContain('Audited financial statements');
  });

  it('renders Mushak 9.1 Part 5 Note 26-27 clawback and Part 10 excess-credit carry-forward in en-BD and bn-BD', () => {
    const vatDraft = makeVatReturnDraft();
    const enHtml = renderToString(
      createElement(
        Harness,
        null,
        createElement(VatMushakRegistersPanel, {
          report: vatDraft,
          locale: 'en-BD',
          money: moneyFor('en-BD'),
          page: 1,
          onPage: () => {},
          companyId: 'comp-1',
          fiscalYearId: 'fy-1',
        }),
      ),
    );
    expect(enHtml).toContain('Note 26–27');
    expect(enHtml).toContain('Includes 30.00 BDT Mushak 6.8 debit note VAT clawback');
    expect(enHtml).toContain('৳ 35.00');
    expect(enHtml).toContain('Excess input carried forward');
    expect(enHtml).toContain('Note 65: Closing VAT balance carried forward');
    expect(enHtml).toContain('৳ 50.00');
    expect(enHtml).not.toContain('undefined');
    expect(enHtml).not.toContain('NaN');

    const bnHtml = renderToString(
      createElement(
        Harness,
        null,
        createElement(VatMushakRegistersPanel, {
          report: vatDraft,
          locale: 'bn-BD',
          money: moneyFor('bn-BD'),
          page: 1,
          onPage: () => {},
          companyId: 'comp-1',
          fiscalYearId: 'fy-1',
        }),
      ),
    );
    expect(bnHtml).toContain('নোট ২৬–২৭');
    expect(bnHtml).toContain('অতিরিক্ত ইনপুট বহন');
    expect(bnHtml).toContain('নোট ৬৫: সমাপনী ভ্যাট জের');
    expect(bnHtml).toContain('৩৫.০০');
    expect(bnHtml).toContain('৫০.০০');
    expect(bnHtml).not.toContain('undefined');
    expect(bnHtml).not.toContain('NaN');
  });

  it('aligns Mushak 9.1 print calculations with computeVatReturnBalances for negative-net treasury carry-forward and DEBIT_NOTE Note 26-27', () => {
    const baseDoc: Omit<
      CommercialDoc,
      'id' | 'doc_type' | 'doc_number' | 'base_poisha' | 'vat_poisha' | 'gross_poisha' | 'net_payable_poisha'
    > = {
      doc_date: '2026-11-15',
      due_date: '2026-11-30',
      party_id: 'pty-1',
      party_name_en: 'Party Co',
      party_name_bn: 'পার্টি কোং',
      bin_unit_id: 'BU-1',
      lines: [],
      sd_poisha: 0n,
      vds_poisha: 0n,
      tds_poisha: 0n,
      tax_category: 'STANDARD_15',
      tds_nature: 'NONE',
      payment_method: 'BANK',
      status: 'POSTED',
      narration_en: 'Test',
      narration_bn: 'পরীক্ষা',
      reverse_charge: false,
      created_by: 'u1',
      created_at: '2026-11-15T00:00:00Z',
      settled_poisha: 0n,
      book_type: 'STATUTORY_BD',
    };

    const excessDocs: CommercialDoc[] = [
      {
        ...baseDoc,
        id: 's1',
        doc_type: 'SALES_INVOICE',
        doc_number: 'INV-1',
        base_poisha: 333_333n,
        vat_poisha: 50_000n,
        gross_poisha: 383_333n,
        net_payable_poisha: 383_333n,
      },
      {
        ...baseDoc,
        id: 'p1',
        doc_type: 'PURCHASE_BILL',
        doc_number: 'PB-1',
        base_poisha: 800_000n,
        vat_poisha: 120_000n,
        gross_poisha: 920_000n,
        net_payable_poisha: 920_000n,
      },
    ];
    const challans: Challan[] = [
      {
        id: 'ch-1',
        challan_number: 'TC-VAT-01',
        type: 'VAT',
        period_code: '2026-11',
        amount_poisha: 15_000n,
        economic_code: '1/1133/0000/0311',
        deposit_date: '2026-11-20',
        status: 'DEPOSITED',
        certificate_numbers: [],
        narration: 'VAT treasury deposit',
      },
    ];
    const excessSummary = computeMushak91PrintSummary({
      docs: excessDocs,
      period: '2026-11',
      certificates: [] as VdsCertificate[],
      challans,
    });
    expect(excessSummary.netPayable).toBe(-70_000n);
    expect(excessSummary.totalTreasuryDeposited).toBe(15_000n);
    expect(excessSummary.closingBalance).toBe(85_000n);

    const dnDocs: CommercialDoc[] = [
      {
        ...baseDoc,
        id: 's2',
        doc_type: 'SALES_INVOICE',
        doc_number: 'INV-2',
        base_poisha: 200_000n,
        vat_poisha: 30_000n,
        gross_poisha: 230_000n,
        net_payable_poisha: 230_000n,
      },
      {
        ...baseDoc,
        id: 'p2',
        doc_type: 'PURCHASE_BILL',
        doc_number: 'PB-2',
        base_poisha: 100_000n,
        vat_poisha: 15_000n,
        gross_poisha: 115_000n,
        net_payable_poisha: 115_000n,
      },
      {
        ...baseDoc,
        id: 'dn1',
        doc_type: 'DEBIT_NOTE' as unknown as CommercialDoc['doc_type'],
        doc_number: 'DN-1',
        base_poisha: 20_000n,
        vat_poisha: 3_000n,
        gross_poisha: 23_000n,
        net_payable_poisha: 23_000n,
      },
    ];
    const dnSummary = computeMushak91PrintSummary({
      docs: dnDocs,
      period: '2026-11',
      certificates: [],
      challans: [],
      abnormalWastageClawback: 1_000n,
    });
    expect(dnSummary.claimable).toBe(12_000n);
    expect(dnSummary.debitNoteVatClawback).toBe(3_000n);
    expect(dnSummary.note26And27Total).toBe(4_000n);
    expect(dnSummary.increasingTotal).toBe(4_000n);
    expect(dnSummary.netPayable).toBe(19_000n);

    const printHtml = renderToString(
      createElement(
        Harness,
        null,
        createElement(StatutoryPrintModal, {
          open: true,
          mode: 'MUSHAK_9_1',
          periodCode: '2026-10',
          onClose: () => {},
        }),
      ),
    );
    expect(printHtml).toContain('Note 26–27');
    expect(printHtml).toContain('Closing balance c/f');
    expect(printHtml).not.toContain('undefined');
    expect(printHtml).not.toContain('NaN');
  });

  it('renders CorporateTaxItaPanel for REGULAR_TAX, SECTION_163_AIT_FLOOR (s.154 refundable), and SECTION_163_TURNOVER_TAX', () => {
    const audit = makeCorporateTaxAudit();

    const regularHtml = renderToString(
      createElement(CorporateTaxItaPanel, {
        schedule: makeCorporateTaxSchedule('REGULAR_TAX'),
        audit,
        locale: 'en-BD',
        money: moneyFor('en-BD'),
      }),
    );
    expect(regularHtml).toContain('Regular corporate tax');
    expect(regularHtml).toContain('Regular corporate tax binding');
    expect(regularHtml).toContain('Net tax payable');
    expect(regularHtml).toContain('৳ 51,945.00');
    expect(regularHtml).not.toContain('undefined');
    expect(regularHtml).not.toContain('NaN');

    const aitFloorHtml = renderToString(
      createElement(CorporateTaxItaPanel, {
        schedule: makeCorporateTaxSchedule('SECTION_163_AIT_FLOOR'),
        audit,
        locale: 'en-BD',
        money: moneyFor('en-BD'),
      }),
    );
    expect(aitFloorHtml).toContain('Section 163 settled AIT floor');
    expect(aitFloorHtml).toContain('Section 163 minimum tax binding');
    expect(aitFloorHtml).toContain('Refundable excess s.154 AIT');
    expect(aitFloorHtml).toContain('৳ 1,000.00');
    expect(aitFloorHtml).toContain('customer TDS and import AIT form non-refundable minimum tax');
    expect(aitFloorHtml).not.toContain('undefined');
    expect(aitFloorHtml).not.toContain('NaN');

    const aitFloorBnHtml = renderToString(
      createElement(CorporateTaxItaPanel, {
        schedule: makeCorporateTaxSchedule('SECTION_163_AIT_FLOOR'),
        audit,
        locale: 'bn-BD',
        money: moneyFor('bn-BD'),
      }),
    );
    expect(aitFloorBnHtml).toContain('ফেরতযোগ্য অতিরিক্ত ধারা ১৫৪ এআইটি');
    expect(aitFloorBnHtml).toContain('১,০০০.০০');
    expect(aitFloorBnHtml).toContain('ধারা ১৬৩ অনুযায়ী গ্রাহকের টিডিএস ও আমদানি এআইটি অফেরতযোগ্য ন্যূনতম কর');

    const turnoverHtml = renderToString(
      createElement(CorporateTaxItaPanel, {
        schedule: makeCorporateTaxSchedule('SECTION_163_TURNOVER_TAX'),
        audit,
        locale: 'en-BD',
        money: moneyFor('en-BD'),
      }),
    );
    expect(turnoverHtml).toContain('Section 163 turnover tax');
    expect(turnoverHtml).toContain('Section 163 minimum tax binding');
    expect(turnoverHtml).toContain('BDT 3 crore gross-receipts threshold');
    expect(turnoverHtml).toContain('৳ 1,90,000.00');
    expect(turnoverHtml).not.toContain('undefined');
    expect(turnoverHtml).not.toContain('NaN');
  });

  it('renders WithholdingReturnPage with Schedules A-D, proportional partial-payment gross/base, and split-challan rows without key collisions', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const ret = makeWithholdingReturn();
      const html = renderToString(
        createElement(Harness, null, createElement(WithholdingReturnPage, { initialReturn: ret })),
      );
      expect(html).toContain('Section 177 Withholding Tax Return');
      expect(html).toContain('Schedule A — Sec 86 Salaries (3)');
      expect(html).toContain('Schedule B — Sec 88/89 Goods &amp; Contracts (1)');
      expect(html).toContain('Schedule C — Sec 109 Rent (1)');
      expect(html).toContain('Schedule D — Sec 90/92 Professional &amp; Media (1)');
      expect(html).toContain('Gross Payment');
      expect(html).toContain('Taxable Base');
      expect(html).toContain('TC-SAL-01');
      expect(html).toContain('TC-SAL-02');
      expect(html).toContain('Pending Deposit');
      expect(html).toContain('৳ 575.00');
      expect(html).toContain('৳ 500.00');
      expect(html).toContain('+50% Sec 134 Penalty');
      expect(html).toContain('Late Challan (&gt;15th)');
      expect(html).not.toContain('৳৳');
      expect(html).not.toContain('undefined');
      expect(html).not.toContain('NaN');
      const keyWarnings = errorSpy.mock.calls.filter((args) =>
        args.some((arg) => {
          const msg = String(arg).toLowerCase();
          return msg.includes('same key') || msg.includes('unique "key"');
        }),
      );
      expect(keyWarnings).toEqual([]);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('renders ReportPrintModal with draft/partial scope disclosures, missing BIN notice, and exact signed 9,007,199,254,740,993 poisha (REP-002/REP-003)', () => {
    const pnlReport: ProfitAndLossReport = {
      reportKey: 'PROFIT_AND_LOSS',
      titleEn: 'Statement of profit or loss',
      titleBn: 'মুনাফা বা ক্ষতির বিবরণী',
      scope: {
        companyId: 'comp-1',
        companyName: 'Unregistered Test Ltd.',
        companyBin: null,
        branchId: null,
        branchCode: null,
        branchName: null,
        branchScope: 'UNASSIGNED',
        periodId: null,
        periodCode: null,
        from: '2025-07-01',
        to: '2026-06-30',
        asOf: null,
        comparativeFrom: null,
        comparativeTo: null,
        comparativeAsOf: null,
        labelEn: 'for the year ended 30 June 2026',
        labelBn: '৩০ জুন ২০২৬',
        comparativeLabelEn: null,
        comparativeLabelBn: null,
      },
      basis: 'POSTED_JOURNALS',
      reviewStatus: 'PENDING_ACCOUNTANT_REVIEW',
      template: {
        key: 'PROFIT_AND_LOSS',
        version: 'bd-management-accounts-v1',
        reviewStatus: 'PENDING_ACCOUNTANT_REVIEW',
        source: 'Internal management-accounts mapping',
        labelEn: 'Management accounts — unaudited',
        labelBn: 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়',
        filingClaim: false,
      },
      checks: [],
      canExport: true,
      generatedAt: '2026-06-30T12:00:00Z',
      sections: [
        {
          key: 'revenue',
          titleEn: 'Revenue',
          titleBn: 'রাজস্ব',
          lines: [
            {
              accountId: 'acc-1',
              accountCode: '4010',
              accountNameEn: 'Service Revenue',
              accountNameBn: 'সেবা রাজস্ব',
              amountPoisha: '9007199254740993',
              comparativePoisha: '0',
              kind: 'ACCOUNT',
              note: null,
            },
          ],
          totalPoisha: '9007199254740993',
          comparativeTotalPoisha: '0',
        },
      ],
      totals: {
        revenuePoisha: '9007199254740993',
        costOfSalesPoisha: '0',
        grossProfitPoisha: '9007199254740993',
        operatingProfitPoisha: '-9007199254740993',
        profitBeforeTaxPoisha: '-9007199254740993',
        taxExpensePoisha: '0',
        profitForPeriodPoisha: '-9007199254740993',
      },
    };
    const html = renderToString(
      createElement(ReportPrintPreviewSheet, {
        report: pnlReport,
        reportKey: 'PROFIT_AND_LOSS',
        locale: 'en-BD',
        money: moneyFor('en-BD'),
      }),
    );
    expect(html).toContain('Not recorded (unregistered / missing)');
    expect(html).toContain('Unassigned branch entries only (partial scope)');
    expect(html).toContain('Draft / Partial Scope Disclosure');
    expect(html).toContain('None (unaudited)');
    expect(html).toContain('9,00,71,99,25,47,409.93');
    expect(html).toContain('−৳ 9,00,71,99,25,47,409.93');
    expect(html).not.toContain('.94');
  });
});
