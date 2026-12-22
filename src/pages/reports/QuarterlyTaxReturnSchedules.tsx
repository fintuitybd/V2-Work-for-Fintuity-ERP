import { Printer } from 'lucide-react';
import { Dialog } from '../../components/ui/Dialog';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { type VatReturnDraft } from '../../reports/api';
import type { BdQuarterId } from './QuarterlyTaxReturnWorkbench';
import { poishaToBdtPlain } from './reportFormat';

type Props = {
  L: (en: string, bn: string) => string;
  companyName: string;
  from: string;
  fyStartYear: number;
  locale: 'en-BD' | 'bn-BD';
  metrics: {
    grossPayments: bigint;
    tdsDeducted: bigint;
    vdsDeducted: bigint;
    depositedTotal: bigint;
    outstandingTotal: bigint;
  };
  missingBinCount: number;
  missingTinCount: number;
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  printOpen: boolean;
  quarterDef: { id: BdQuarterId; en: string; bn: string; range: (startYear: number) => { from: string; to: string } };
  sectionBreakdown: {
    key: string;
    taxType: string;
    sectionLabel: string;
    economicCode: string;
    count: number;
    basePoisha: bigint;
    withheldPoisha: bigint;
    depositedPoisha: bigint;
    pendingPoisha: bigint;
  }[];
  setPrintOpen: import('react').Dispatch<import('react').SetStateAction<boolean>>;
  supplierAudit: {
    key: string;
    partyCode: string;
    partyName: string;
    tin: string;
    bin: string;
    txnCount: number;
    grossPoisha: bigint;
    withheldPoisha: bigint;
    hasTds: boolean;
    hasVds: boolean;
  }[];
  to: string;
  vatDraft: VatReturnDraft | null;
};

export function QuarterlyTaxReturnSchedules({
  L,
  companyName,
  from,
  fyStartYear,
  locale,
  metrics,
  missingBinCount,
  missingTinCount,
  money,
  printOpen,
  quarterDef,
  sectionBreakdown,
  setPrintOpen,
  supplierAudit,
  to,
  vatDraft,
}: Props) {
  return (
    <>
      <section className="ql-card p-4 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[16px] font-semibold text-ql-ink">
              {L('Withholding Breakdown by Section & Economic Code', 'ধারা ও অর্থনৈতিক কোড অনুযায়ী উৎসে কর বিভাজন')}
            </h3>
            <p className="text-[12px] text-ql-ink-muted">
              {L(
                'Aggregated quarterly TDS & VDS schedules aligned to ITA 2023 and Mushak 6.6',
                'আয়কর আইন ২০২৩ এবং মূসক ৬.৬ অনুযায়ী ত্রৈমাসিক টিডিএস ও ভিডিএস সারসংক্ষেপ',
              )}
            </p>
          </div>
          {vatDraft ? (
            <span className="ql-badge ql-badge-neutral">
              {L('Mushak 9.1 Net VAT', 'মূসক ৯.১ নিট ভ্যাট')}:{' '}
              <span className="ql-num">{money(BigInt(vatDraft.totals.netPayablePoisha ?? '0'))}</span>
            </span>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table className="ql-table w-full min-w-[820px] text-[12px]">
            <caption className="sr-only">
              {L('Withholding breakdown by section and economic code', 'ধারা ও অর্থনৈতিক কোড অনুযায়ী উৎসে কর বিভাজন')}
            </caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">
                  {L('Tax Type', 'করের ধরন')}
                </th>
                <th scope="col" className="text-left">
                  {L('ITA 2023 / VAT Section', 'আয়কর / ভ্যাট ধারা')}
                </th>
                <th scope="col" className="text-left">
                  {L('Economic Code', 'অর্থনৈতিক কোড')}
                </th>
                <th scope="col" className="text-right">
                  {L('Items', 'সংখ্যা')}
                </th>
                <th scope="col" className="text-right">
                  {L('Gross Base', 'মোট ভিত্তি')}
                </th>
                <th scope="col" className="text-right">
                  {L('Tax Withheld', 'কর্তিত কর')}
                </th>
                <th scope="col" className="text-right">
                  {L('Deposited', 'জমাকৃত')}
                </th>
                <th scope="col" className="text-right">
                  {L('Outstanding', 'বকেয়া')}
                </th>
              </tr>
            </thead>
            <tbody>
              {sectionBreakdown.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-ql-ink-muted">
                    {L(
                      'No withholding activity recorded in this quarter.',
                      'এই ত্রৈমাসিকে কোনো উৎসে কর লেনদেন পাওয়া যায়নি।',
                    )}
                  </td>
                </tr>
              ) : (
                sectionBreakdown.map((sec) => (
                  <tr key={sec.key}>
                    <td className="font-semibold">
                      {sec.taxType === 'REVERSE_CHARGE' ? humanizeEnumLabel('REVERSE_CHARGE', locale) : sec.taxType}
                    </td>
                    <td>{sec.sectionLabel}</td>
                    <td className="ql-num">{sec.economicCode}</td>
                    <td className="text-right ql-num">{sec.count}</td>
                    <td className="text-right ql-num">{money(sec.basePoisha, { symbol: false })}</td>
                    <td className="text-right ql-num font-semibold">{money(sec.withheldPoisha, { symbol: false })}</td>
                    <td className="text-right ql-num text-ql-success">
                      {money(sec.depositedPoisha, { symbol: false })}
                    </td>
                    <td className="text-right ql-num text-ql-warning">{money(sec.pendingPoisha, { symbol: false })}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
      <section className="ql-card p-4 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[16px] font-semibold text-ql-ink">
              {L('Supplier TIN / BIN Filing Readiness Audit', 'সরবরাহকারীর ই-টিন / বিআইএন দাখিল প্রস্তুতি অডিট')}
            </h3>
            <p className="text-[12px] text-ql-ink-muted">
              {L(
                'Verify 12-digit e-TIN (ITA s.134 penalty check) and 13-digit VAT BIN before filing quarterly returns.',
                'ত্রৈমাসিক রিটার্ন দাখিলের পূর্বে ১২-অঙ্কের ই-টিন (ধারা ১৩৪ জরিমানা প্রতিরোধ) ও ১৩-অঙ্কের ভ্যাট বিআইএন যাচাই করুন।',
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className={`ql-badge ${missingTinCount > 0 ? 'ql-badge-danger' : 'ql-badge-success'}`}>
              {missingTinCount > 0
                ? L(`${missingTinCount} supplier(s) missing e-TIN`, `${missingTinCount} জন সরবরাহকারীর ই-টিন নেই`)
                : L('All e-TINs verified', 'সকল ই-টিন যাচাইকৃত')}
            </span>
            <span className={`ql-badge ${missingBinCount > 0 ? 'ql-badge-warn' : 'ql-badge-success'}`}>
              {missingBinCount > 0
                ? L(`${missingBinCount} supplier(s) missing BIN`, `${missingBinCount} জন সরবরাহকারীর বিআইএন নেই`)
                : L('All VAT BINs verified', 'সকল বিআইএন যাচাইকৃত')}
            </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="ql-table w-full min-w-[820px] text-[12px]">
            <caption className="sr-only">
              {L('Supplier TIN and BIN filing readiness audit', 'সরবরাহকারীর ই-টিন ও বিআইএন দাখিল প্রস্তুতি অডিট')}
            </caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">
                  {L('Supplier', 'সরবরাহকারী')}
                </th>
                <th scope="col" className="text-left">
                  {L('12-Digit e-TIN', '১২-অঙ্কের ই-টিন')}
                </th>
                <th scope="col" className="text-left">
                  {L('13-Digit BIN', '১৩-অঙ্কের বিআইএন')}
                </th>
                <th scope="col" className="text-right">
                  {L('Txns', 'লেনদেন')}
                </th>
                <th scope="col" className="text-right">
                  {L('Gross Payments', 'মোট পরিশোধ')}
                </th>
                <th scope="col" className="text-right">
                  {L('Tax Withheld', 'কর্তিত কর')}
                </th>
                <th scope="col" className="text-left">
                  {L('Filing Readiness', 'দাখিল প্রস্তুতি')}
                </th>
              </tr>
            </thead>
            <tbody>
              {supplierAudit.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-ql-ink-muted">
                    {L(
                      'No supplier withholding transactions in this quarter.',
                      'এই ত্রৈমাসিকে কোনো সরবরাহকারীর উৎসে কর লেনদেন নেই।',
                    )}
                  </td>
                </tr>
              ) : (
                supplierAudit.map((sup) => {
                  const tinOk = Boolean(sup.tin);
                  const binOk = Boolean(sup.bin);
                  return (
                    <tr key={sup.key}>
                      <td>
                        <p className="font-semibold text-ql-ink">{sup.partyName}</p>
                        {sup.partyCode ? <p className="ql-num text-[12px] text-ql-ink-muted">{sup.partyCode}</p> : null}
                      </td>
                      <td className="ql-num">
                        {sup.tin || (
                          <span className="ql-badge ql-badge-danger">{L('e-TIN Needed', 'ই-টিন প্রয়োজন')}</span>
                        )}
                      </td>
                      <td className="ql-num">
                        {sup.bin || (
                          <span className="ql-badge ql-badge-warn">{L('BIN Needed', 'বিআইএন প্রয়োজন')}</span>
                        )}
                      </td>
                      <td className="text-right ql-num">{sup.txnCount}</td>
                      <td className="text-right ql-num">{money(sup.grossPoisha, { symbol: false })}</td>
                      <td className="text-right ql-num font-semibold">
                        {money(sup.withheldPoisha, { symbol: false })}
                      </td>
                      <td>
                        {tinOk && binOk ? (
                          <span className="ql-badge ql-badge-success">
                            {L('Ready for Filing', 'দাখিলের জন্য প্রস্তুত')}
                          </span>
                        ) : !tinOk && sup.hasTds ? (
                          <span className="ql-badge ql-badge-danger">
                            {L('Missing e-TIN (Sec 134 risk)', 'ই-টিন অনুপস্থিত (ধারা ১৩৪ ঝুঁকি)')}
                          </span>
                        ) : (
                          <span className="ql-badge ql-badge-warn">
                            {L('Update Tax Profile', 'কর তথ্য হালনাগাদ প্রয়োজন')}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
      <Dialog
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        size="xl"
        maxWidth="48rem"
        title={L('Quarterly Withholding & AIT Return Summary', 'ত্রৈমাসিক উৎসে কর ও এআইটি রিটার্ন সারসংক্ষেপ')}
        description={`${companyName} · FY ${fyStartYear}-${fyStartYear + 1} · ${L(quarterDef.en, quarterDef.bn)} (${from} – ${to})`}
        closeLabel={L('Close', 'বন্ধ')}
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPrintOpen(false)}
              className="ql-btn ql-btn-secondary min-h-10 px-3 text-[12.5px]"
            >
              {L('Close', 'বন্ধ')}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="ql-btn ql-btn-primary min-h-10 px-3.5 text-[12.5px]"
            >
              <Printer size={14} /> {L('Print / Save PDF', 'প্রিন্ট / পিডিএফ')}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <dl className="ql-card grid grid-cols-2 divide-y divide-ql-border sm:grid-cols-4 sm:divide-x sm:divide-y-0 text-[12px]">
            <div className="p-3">
              <dt className="text-ql-ink-muted">{L('Gross Payments', 'মোট পরিশোধ')}</dt>
              <dd className="ql-num mt-0.5 font-semibold text-ql-ink">{money(metrics.grossPayments)}</dd>
            </div>
            <div className="p-3">
              <dt className="text-ql-ink-muted">{L('TDS Deducted', 'কর্তিত টিডিএস')}</dt>
              <dd className="ql-num mt-0.5 font-semibold text-ql-ink">{money(metrics.tdsDeducted)}</dd>
            </div>
            <div className="p-3">
              <dt className="text-ql-ink-muted">{L('VDS Deducted', 'কর্তিত ভিডিএস')}</dt>
              <dd className="ql-num mt-0.5 font-semibold text-ql-ink">{money(metrics.vdsDeducted)}</dd>
            </div>
            <div className="p-3">
              <dt className="text-ql-ink-muted">{L('Deposited', 'জমাকৃত')}</dt>
              <dd className="ql-num mt-0.5 font-semibold text-ql-ink">{money(metrics.depositedTotal)}</dd>
            </div>
          </dl>
          <div className="overflow-x-auto">
            <table className="ql-table w-full min-w-[540px] text-[12px]">
              <caption className="sr-only">
                {L('Quarterly withholding return breakdown by tax section', 'ধারা অনুযায়ী ত্রৈমাসিক উৎসে কর বিভাজন')}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="text-left">
                    {L('Tax', 'কর')}
                  </th>
                  <th scope="col" className="text-left">
                    {L('Section / Schedule', 'ধারা / তফসিল')}
                  </th>
                  <th scope="col" className="text-left">
                    {L('Economic Code', 'অর্থনৈতিক কোড')}
                  </th>
                  <th scope="col" className="text-right">
                    {L('Base (BDT)', 'ভিত্তি (টাকা)')}
                  </th>
                  <th scope="col" className="text-right">
                    {L('Withheld (BDT)', 'কর্তিত কর (টাকা)')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sectionBreakdown.map((sec) => (
                  <tr key={sec.key}>
                    <td className="font-semibold">{sec.taxType}</td>
                    <td>{sec.sectionLabel}</td>
                    <td className="ql-num">{sec.economicCode}</td>
                    <td className="text-right ql-num">{poishaToBdtPlain(sec.basePoisha)}</td>
                    <td className="text-right ql-num font-semibold">{poishaToBdtPlain(sec.withheldPoisha)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Dialog>
    </>
  );
}
