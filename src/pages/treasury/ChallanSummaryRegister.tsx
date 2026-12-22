import { Download, RefreshCw } from 'lucide-react';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import type { TreasuryTaxType } from '../../treasury/api';
import { EmptyState } from '../purchases/purchasesUi';
import { INPUT_CLASS } from '../setup/setupUi';
import type { ChallanBucket } from './ChallanSummaryPanel';
import type { BdFiscalQuarterKey } from './treasuryUi';
import { TableLoadingSkeleton, taxLabel, TreasurySection } from './treasuryUi';

type Props = {
  L: (en: string, bn: string) => string;
  buckets: ChallanBucket[];
  exportBatchSummaryCsv: () => void;
  exportItemsCsv: (
    subset: {
      yearMonth: string;
      fiscalYear: string;
      quarter: BdFiscalQuarterKey;
      quarterLabelEn: string;
      quarterLabelBn: string;
      id: string;
      taxType: TreasuryTaxType;
      sourceType: 'BILL' | 'PAYMENT';
      taxPeriod: string;
      partyId: string;
      partyCode: string;
      partyNameEn: string;
      billId: string | null;
      billNo: string | null;
      supplierInvoiceNo: string | null;
      paymentId: string | null;
      paymentNumber: string | null;
      basePoisha: string;
      baseBdt: string;
      rateBps: number;
      amountPoisha: string;
      amountBdt: string;
      economicCode: string | null;
      status: import('../../treasury/api').TreasuryLiabilityStatus;
      challanId: string | null;
      challanNumber: string | null;
      depositedAt: string | null;
      certificateId: string | null;
      certificateNumber: string | null;
      certificateStatus: import('../../treasury/api').TreasuryCertificateStatus | null;
      createdAt: string;
    }[],
    filenamePrefix: string,
  ) => void;
  filtered: {
    yearMonth: string;
    fiscalYear: string;
    quarter: BdFiscalQuarterKey;
    quarterLabelEn: string;
    quarterLabelBn: string;
    id: string;
    taxType: TreasuryTaxType;
    sourceType: 'BILL' | 'PAYMENT';
    taxPeriod: string;
    partyId: string;
    partyCode: string;
    partyNameEn: string;
    billId: string | null;
    billNo: string | null;
    supplierInvoiceNo: string | null;
    paymentId: string | null;
    paymentNumber: string | null;
    basePoisha: string;
    baseBdt: string;
    rateBps: number;
    amountPoisha: string;
    amountBdt: string;
    economicCode: string | null;
    status: import('../../treasury/api').TreasuryLiabilityStatus;
    challanId: string | null;
    challanNumber: string | null;
    depositedAt: string | null;
    certificateId: string | null;
    certificateNumber: string | null;
    certificateStatus: import('../../treasury/api').TreasuryCertificateStatus | null;
    createdAt: string;
  }[];
  fiscalYearFilter: string;
  fiscalYears: string[];
  grouping: 'MONTHLY' | 'QUARTERLY';
  load: () => Promise<void>;
  loading: boolean;
  locale: import('../../core/i18n').Locale;
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  setFiscalYearFilter: import('react').Dispatch<import('react').SetStateAction<string>>;
  setGrouping: import('react').Dispatch<import('react').SetStateAction<'MONTHLY' | 'QUARTERLY'>>;
  setStatusFilter: import('react').Dispatch<import('react').SetStateAction<'PENDING' | 'DEPOSITED' | 'ALL'>>;
  setTaxFilter: import('react').Dispatch<import('react').SetStateAction<'' | TreasuryTaxType>>;
  statusFilter: 'PENDING' | 'DEPOSITED' | 'ALL';
  taxFilter: '' | TreasuryTaxType;
};

export function ChallanSummaryRegister({
  L,
  buckets,
  exportBatchSummaryCsv,
  exportItemsCsv,
  filtered,
  fiscalYearFilter,
  fiscalYears,
  grouping,
  load,
  loading,
  locale,
  money,
  setFiscalYearFilter,
  setGrouping,
  setStatusFilter,
  setTaxFilter,
  statusFilter,
  taxFilter,
}: Props) {
  return (
    <>
      <TreasurySection
        title={L('Monthly & Quarterly Challan Summary', 'মাসিক ও ত্রৈমাসিক চালান সারসংক্ষেপ')}
        subtitle={L(
          'Economic Code batching across Bangladesh Fiscal Quarters (Q1–Q4)',
          'বাংলাদেশ অর্থবছরের ত্রৈমাসিক (Q1–Q4) ও অর্থনৈতিক কোড অনুযায়ী এ-চালান ব্যাচিং',
        )}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
              disabled={buckets.length === 0}
              onClick={exportBatchSummaryCsv}
            >
              <Download size={15} aria-hidden="true" />{' '}
              {L('Export Challan Summary CSV', 'চালান সারসংক্ষেপ সিএসভি ডাউনলোড')}
            </button>
            <button
              type="button"
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
              disabled={filtered.length === 0}
              onClick={() => exportItemsCsv(filtered, 'a-challan-itemized-schedule')}
            >
              <Download size={15} aria-hidden="true" /> {L('Export Detailed Schedule CSV', 'বিস্তারিত তালিকা সিএসভি')}
            </button>
            <button type="button" className="ql-btn ql-btn-ghost min-h-10 text-[13px]" onClick={() => void load()}>
              <RefreshCw size={15} aria-hidden="true" /> {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        }
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
              {L('Grouping period', 'বিভাজন ধরন')}
            </span>
            <div className="ql-seg">
              <button
                type="button"
                className="ql-seg-item"
                data-active={grouping === 'MONTHLY'}
                onClick={() => setGrouping('MONTHLY')}
              >
                {L('Monthly', 'মাসিক')}
              </button>
              <button
                type="button"
                className="ql-seg-item"
                data-active={grouping === 'QUARTERLY'}
                onClick={() => setGrouping('QUARTERLY')}
              >
                {L('Fiscal Quarter (Q1–Q4)', 'অর্থবছরের ত্রৈমাসিক (Q1–Q4)')}
              </button>
            </div>
          </div>

          <div className="grid flex-1 gap-2 sm:max-w-2xl sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                {L('Fiscal year', 'অর্থবছর')}
              </span>
              <select
                className={INPUT_CLASS}
                value={fiscalYearFilter}
                onChange={(e) => setFiscalYearFilter(e.target.value)}
              >
                <option value="ALL">{L('All fiscal years', 'সকল অর্থবছর')}</option>
                {fiscalYears.map((fy) => (
                  <option key={fy} value={fy}>
                    FY {fy}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                {L('Liability status', 'দায়ের অবস্থা')}
              </span>
              <select
                className={INPUT_CLASS}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="ALL">{L('Pending & Deposited', 'অপেক্ষমাণ ও জমাকৃত')}</option>
                <option value="PENDING">{humanizeEnumLabel('PENDING', locale)}</option>
                <option value="DEPOSITED">{humanizeEnumLabel('DEPOSITED', locale)}</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                {L('Tax type', 'করের ধরন')}
              </span>
              <select
                className={INPUT_CLASS}
                value={taxFilter}
                onChange={(e) => setTaxFilter(e.target.value as typeof taxFilter)}
              >
                <option value="">{L('All tax types', 'সকল কর')}</option>
                <option value="VDS">{taxLabel('VDS', locale)}</option>
                <option value="TDS">{taxLabel('TDS', locale)}</option>
                <option value="REVERSE_CHARGE">{taxLabel('REVERSE_CHARGE', locale)}</option>
              </select>
            </label>
          </div>
        </div>

        <div className="mt-4">
          {loading ? (
            <TableLoadingSkeleton rows={4} />
          ) : buckets.length === 0 ? (
            <EmptyState
              title={L('No withholding liabilities in selected filters', 'নির্বাচিত ফিল্টারে কোনো উৎসে কর দায় নেই')}
              hint={L(
                'Post supplier bills or payments with VDS/TDS, or widen your fiscal year and status filters.',
                'ভিডিএস/টিডিএসসহ বিল বা পরিশোধ পোস্ট করুন অথবা ফিল্টার পরিবর্তন করুন।',
              )}
            />
          ) : (
            <DataTableContainer>
              <table className="ql-table min-w-[980px]">
                <caption className="sr-only">
                  {L('Monthly and quarterly treasury challan summary', 'মাসিক ও ত্রৈমাসিক ট্রেজারি চালান সারসংক্ষেপ')}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      {grouping === 'MONTHLY' ? L('Month', 'মাস') : L('Fiscal Quarter', 'অর্থবছরের ত্রৈমাসিক')}
                    </th>
                    <th scope="col">{L('Tax Type', 'করের ধরন')}</th>
                    <th scope="col">{L('Economic Code', 'অর্থনৈতিক কোড')}</th>
                    <th scope="col" className="text-right">
                      {L('Items', 'সংখ্যা')}
                    </th>
                    <th scope="col" className="text-right">
                      {L('Base Amount', 'ভিত্তিমূল্য')}
                    </th>
                    <th scope="col" className="text-right">
                      {L('Tax Withheld', 'কর্তিত কর')}
                    </th>
                    <th scope="col" className="text-right">
                      {L('Pending', 'অপেক্ষমাণ')}
                    </th>
                    <th scope="col" className="text-right">
                      {L('Deposited', 'জমাকৃত')}
                    </th>
                    <th scope="col" className="text-right">
                      {L('Batch CSV', 'ব্যাচ সিএসভি')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {buckets.map((bucket) => (
                    <tr key={bucket.key}>
                      <td className="font-semibold text-ql-ink">{L(bucket.periodLabelEn, bucket.periodLabelBn)}</td>
                      <td className="text-ql-ink-muted">{taxLabel(bucket.taxType, locale)}</td>
                      <td className="ql-num">
                        {bucket.economicCode === 'UNASSIGNED' ? (
                          <span className="ql-badge ql-badge-warn">{L('Code needed', 'কোড প্রয়োজন')}</span>
                        ) : (
                          <span className="ql-badge ql-badge-neutral ql-num">{bucket.economicCode}</span>
                        )}
                      </td>
                      <td className="ql-num text-right">{bucket.count}</td>
                      <td className="ql-num text-right">{money(bucket.basePoisha, { symbol: false })}</td>
                      <td className="ql-num text-right font-semibold text-ql-ink">
                        {money(bucket.taxPoisha, { symbol: false })}
                      </td>
                      <td className="ql-num text-right text-ql-warning">
                        {money(bucket.pendingPoisha, { symbol: false })}
                      </td>
                      <td className="ql-num text-right text-ql-success">
                        {money(bucket.depositedPoisha, { symbol: false })}
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          className="ql-btn ql-btn-ghost min-h-9 px-2.5 text-[12px]"
                          onClick={() =>
                            exportItemsCsv(
                              bucket.items,
                              `a-challan-${bucket.periodSort}-${bucket.taxType.toLowerCase()}-${bucket.economicCode.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
                            )
                          }
                        >
                          <Download size={13} aria-hidden="true" /> CSV
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
          )}
        </div>
      </TreasurySection>
    </>
  );
}
