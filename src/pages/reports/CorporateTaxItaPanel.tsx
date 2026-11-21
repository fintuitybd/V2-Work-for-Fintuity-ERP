import { localized } from '../../core/i18n';
import type { CorporateTaxScheduleDto, ItaSection30AuditDto } from '../../reports/api';

export interface CorporateTaxItaPanelProps {
  schedule: CorporateTaxScheduleDto;
  audit: ItaSection30AuditDto;
  locale: 'en-BD' | 'bn-BD';
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
}

function rateLabel(basisPoints: number) {
  const digits = String(basisPoints).padStart(3, '0');
  return `${digits.slice(0, -2)}.${digits.slice(-2)}%`;
}

export default function CorporateTaxItaPanel({
  schedule,
  audit,
  locale,
  money,
}: CorporateTaxItaPanelProps) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const amount = (poisha: string) => money(BigInt(poisha));
  const count = new Intl.NumberFormat(locale);
  const { section55AddBacks, depreciationTiming, section163MinimumTax, taxCredits } = schedule;
  const taxBasis = {
    REGULAR_TAX: L('Regular corporate tax', 'নিয়মিত কর্পোরেট কর'),
    SECTION_163_AIT_FLOOR: L('Section 163 settled AIT floor', 'ধারা ১৬৩ পরিশোধিত অগ্রিম করের ন্যূনতম সীমা'),
    SECTION_163_TURNOVER_TAX: L('Section 163 turnover tax', 'ধারা ১৬৩ টার্নওভার কর'),
  }[section163MinimumTax.bindingBasis];

  const overview = [
    [L('Taxable income', 'করযোগ্য আয়'), amount(schedule.taxableIncomePoisha)],
    [L('Regular corporate tax', 'নিয়মিত কর্পোরেট কর'), amount(schedule.regularCorporateTaxPoisha)],
    [L('Applicable corporate tax', 'প্রযোজ্য কর্পোরেট কর'), amount(schedule.applicableCorporateTaxPoisha)],
    [L('Net tax payable', 'নিট প্রদেয় কর'), amount(schedule.netTaxPayablePoisha)],
  ];
  const auditRows = [
    [L('Cash payments over BDT 50,000', '৫০,০০০ টাকার বেশি নগদ পরিশোধ'), amount(audit.cashOver50kPoisha)],
    [L('Cash bills', 'নগদ বিল'), count.format(audit.violations.cashBillCount)],
    [L('Cash payments', 'নগদ পরিশোধ'), count.format(audit.violations.cashPaymentCount)],
    [L('Petty cash vouchers', 'খুচরা নগদ ভাউচার'), count.format(audit.violations.pettyCashVoucherCount)],
    [L('Expenses with unverified PSR', 'রিটার্ন জমার অযাচাইকৃত প্রমাণসহ ব্যয়'), amount(audit.unverifiedPsrExpensePoisha)],
    [L('Bills with unverified PSR', 'রিটার্ন জমার অযাচাইকৃত প্রমাণসহ বিল'), count.format(audit.violations.unverifiedPsrBillCount)],
    [L('Expenses with unverified VDS', 'অযাচাইকৃত উৎসে মূসকসহ ব্যয়'), amount(audit.unverifiedVdsExpensePoisha)],
    [L('Bills with unverified VDS', 'অযাচাইকৃত উৎসে মূসকসহ বিল'), count.format(audit.violations.unverifiedVdsBillCount)],
    [L('IAS 16 book depreciation', 'আইএএস ১৬ হিসাবগত অবচয়'), amount(audit.bookDepreciationPoisha)],
    [L('Third Schedule tax depreciation', 'তৃতীয় তফসিল অনুযায়ী কর অবচয়'), amount(audit.taxDepreciation3rdSchedulePoisha)],
    [L('Settled advance income tax (AIT)', 'পরিশোধিত অগ্রিম আয়কর (এআইটি)'), amount(audit.aitSettledPoisha)],
  ];
  const addBacks = [
    [L('Accounting profit before tax', 'করপূর্ব হিসাবগত মুনাফা'), amount(schedule.accountingProfitBeforeTaxPoisha)],
    [L('Cash payments over BDT 50,000', '৫০,০০০ টাকার বেশি নগদ পরিশোধ'), amount(section55AddBacks.cashPaymentsOver50kPoisha)],
    [L('Excess perquisites', 'সীমাতিরিক্ত আনুষঙ্গিক সুবিধা'), amount(section55AddBacks.excessPerquisitesPoisha)],
    [L('Excess entertainment', 'সীমাতিরিক্ত আপ্যায়ন ব্যয়'), amount(section55AddBacks.excessEntertainmentPoisha)],
    [L('Other inadmissible amounts', 'অন্যান্য অননুমোদিত পরিমাণ'), amount(section55AddBacks.otherInadmissiblePoisha)],
    [L('Total add-backs', 'মোট পুনঃসংযোজন'), amount(section55AddBacks.totalAddBacksPoisha)],
    [L('Book depreciation', 'হিসাবগত অবচয়'), amount(depreciationTiming.accountingDepreciationPoisha)],
    [L('Third Schedule tax depreciation', 'তৃতীয় তফসিল অনুযায়ী কর অবচয়'), amount(depreciationTiming.thirdScheduleTaxDepreciationPoisha)],
    [L('Net depreciation adjustment', 'নিট অবচয় সমন্বয়'), amount(depreciationTiming.netDepreciationAdjustmentPoisha)],
  ];
  const minimumTax = [
    [L('Gross receipts', 'মোট প্রাপ্তি'), amount(schedule.grossReceiptsPoisha)],
    [L('Turnover tax rate', 'টার্নওভার করহার'), rateLabel(section163MinimumTax.turnoverTaxRateBps)],
    [L('Turnover tax', 'টার্নওভার কর'), amount(section163MinimumTax.turnoverTaxPoisha)],
    [L('Settled AIT floor', 'পরিশোধিত অগ্রিম করের ন্যূনতম সীমা'), amount(section163MinimumTax.aitSettledFloorPoisha)],
    [L('Minimum tax floor', 'ন্যূনতম করের সীমা'), amount(section163MinimumTax.minimumTaxFloorPoisha)],
    [L('Tax basis applied', 'প্রয়োগকৃত করের ভিত্তি'), taxBasis],
    [L('AIT paid under section 154', 'ধারা ১৫৪ অনুযায়ী পরিশোধিত অগ্রিম আয়কর'), amount(taxCredits.aitPaidUnderSection154Poisha)],
    [L('Tax deducted by customers', 'গ্রাহকের কর্তনকৃত উৎসে কর'), amount(taxCredits.tdsDeductedByCustomersPoisha)],
    [L('Import AIT', 'আমদানি পর্যায়ের অগ্রিম আয়কর'), amount(taxCredits.importAitPoisha)],
    [L('Total AIT and TDS credits', 'মোট অগ্রিম আয়কর ও উৎসে কর ক্রেডিট'), amount(taxCredits.totalAitAndTdsCreditPoisha)],
  ];
  const sections = [
    {
      title: L('Section 30 audit', 'ধারা ৩০ নিরীক্ষা'),
      rows: auditRows,
    },
    {
      title: L('Section 55 add-backs and depreciation', 'ধারা ৫৫ পুনঃসংযোজন ও অবচয়'),
      rows: addBacks,
    },
    {
      title: L('Section 163 minimum tax and credits', 'ধারা ১৬৩ ন্যূনতম কর ও কর ক্রেডিট'),
      rows: minimumTax,
      note: L(
        'This ERP calculation applies a BDT 3 crore gross-receipts threshold to its turnover-tax calculation.',
        'এই ইআরপির টার্নওভার কর গণনায় মোট প্রাপ্তির সীমা ৩ কোটি টাকা ধরা হয়।',
      ),
    },
  ];
  return (
    <div className="space-y-4" data-testid="corporate-tax-schedule-view">
      <p className="text-[12px] text-ql-ink-muted">
        {L('Corporate tax rate applied', 'প্রয়োগকৃত কর্পোরেট করহার')}{' '}
        <span className="ql-num font-semibold">{rateLabel(schedule.corporateTaxRateBps)}</span>
      </p>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {overview.map(([label, value]) => (
          <div key={label} className="ql-card p-4">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{label}</dt>
            <dd className="ql-num mt-1.5 text-[19px] font-semibold text-ql-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid items-start gap-3 xl:grid-cols-3">
        {sections.map(({ title, rows, note }) => (
          <section key={title} className="ql-card p-4">
            <h3 className="border-b border-ql-border pb-2 text-[14px] font-semibold text-ql-ink">{title}</h3>
            <dl className="divide-y divide-ql-border">
              {rows.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-2 py-2 text-[12px]">
                  <dt className="text-ql-ink-muted">{label}</dt>
                  <dd className="ql-num break-words text-right font-medium text-ql-ink">{value}</dd>
                </div>
              ))}
            </dl>
            {note ? <p className="mt-2 text-[12px] text-ql-ink-muted">{note}</p> : null}
          </section>
        ))}
      </div>
    </div>
  );
}
