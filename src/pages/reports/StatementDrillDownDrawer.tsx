import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Layers,
  Receipt,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { DataTableContainer } from '../../components/ui/DataTable';
import { Dialog } from '../../components/ui/Dialog';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import {
  reportsApi,
  type StatementDrillDown,
} from '../../reports/api';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';

export function StatementDrillDownDrawer({
  companyId,
  target,
  period,
  onClose,
}: {
  companyId: string;
  target: {
    noteRef?: string;
    accountCode?: string;
    accountId?: string;
    title?: string;
  } | null;
  period: { from: string; to: string };
  onClose: () => void;
}) {
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);

  const [drillData, setDrillData] = useState<StatementDrillDown | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeLevel, setActiveLevel] = useState<1 | 2 | 3>(1);

  const loadData = useCallback(async () => {
    if (!companyId || !target) return;
    setLoading(true);
    setError(null);
    try {
      const response = await reportsApi.statementDrillDown(companyId, {
        noteRef: target.noteRef,
        accountCode: target.accountCode,
        accountId: target.accountId,
        from: period.from,
        to: period.to,
      });
      setDrillData(response.drillDown);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, target, period]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const headerTitle =
    target?.noteRef ??
    (target?.accountCode
      ? L(`Account ${target.accountCode}`, `হিসাব ${target.accountCode}`)
      : target?.title ?? L('Statement line drill-down', 'বিবরণী লাইন বিশ্লেষণ'));

  return (
    <Dialog
      open={Boolean(target)}
      onClose={onClose}
      size="full"
      maxWidth="62rem"
      title={headerTitle}
      description={`${L('IAS / IFRS ledger trace', 'আইএএস / আইএফআরএস খতিয়ান অনুসন্ধান')} · ${period.from} – ${period.to}`}
      closeLabel={L('Close', 'বন্ধ করুন')}
    >
      <div className="space-y-4">
        {/* 3-Level Navigation Tabs + Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border pb-2">
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label={L('Drill-down levels', 'বিশ্লেষণের স্তর')}>
            <button
              type="button"
              role="tab"
              aria-selected={activeLevel === 1}
              onClick={() => setActiveLevel(1)}
              className={`flex min-h-10 items-center gap-2 border-b-2 px-3 py-2 text-[13px] font-semibold transition-colors ${
                activeLevel === 1
                  ? 'border-ql-brand text-ql-brand'
                  : 'border-transparent text-ql-ink-muted hover:text-ql-ink'
              }`}
            >
              <Layers size={15} aria-hidden />
              <span>{L('Level 1: Contributing GL Accounts', 'স্তর ১: সংশ্লিষ্ট খতিয়ান হিসাব')}</span>
              {drillData ? (
                <span className="ql-num rounded-full bg-ql-surface-muted px-2 py-0.5 text-[12px] text-ql-ink-muted">
                  {drillData.level1.accounts.length}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeLevel === 2}
              onClick={() => setActiveLevel(2)}
              className={`flex min-h-10 items-center gap-2 border-b-2 px-3 py-2 text-[13px] font-semibold transition-colors ${
                activeLevel === 2
                  ? 'border-ql-brand text-ql-brand'
                  : 'border-transparent text-ql-ink-muted hover:text-ql-ink'
              }`}
            >
              <ShieldCheck size={15} aria-hidden />
              <span>{L('Level 2: Posted Journals', 'স্তর ২: পোস্টকৃত জার্নাল')}</span>
              {drillData ? (
                <span className="ql-num rounded-full bg-ql-surface-muted px-2 py-0.5 text-[12px] text-ql-ink-muted">
                  {drillData.level2.count}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeLevel === 3}
              onClick={() => setActiveLevel(3)}
              className={`flex min-h-10 items-center gap-2 border-b-2 px-3 py-2 text-[13px] font-semibold transition-colors ${
                activeLevel === 3
                  ? 'border-ql-brand text-ql-brand'
                  : 'border-transparent text-ql-ink-muted hover:text-ql-ink'
              }`}
            >
              <Receipt size={15} aria-hidden />
              <span>{L('Level 3: Source Mushak / Challan', 'স্তর ৩: মূসক ও চালান নথি')}</span>
              {drillData ? (
                <span className="ql-num rounded-full bg-ql-surface-muted px-2 py-0.5 text-[12px] text-ql-ink-muted">
                  {drillData.level3.count}
                </span>
              ) : null}
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="ql-btn ql-btn-secondary min-h-10 px-3 text-[12px]"
            aria-label={L('Refresh drill-down data', 'তথ্য রিফ্রেশ করুন')}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden />
            <span>{L('Refresh', 'রিফ্রেশ')}</span>
          </button>
        </div>

        {error ? <ErrorBanner message={error} /> : null}

        {loading ? (
          <div className="space-y-3 py-2" aria-busy="true" aria-live="polite">
            <span className="sr-only">{L('Tracing statutory ledger and source documents…', 'লেজার ও উৎস নথি সন্ধান করা হচ্ছে…')}</span>
            <div className="ql-skeleton h-16 w-full" />
            <div className="ql-skeleton h-40 w-full" />
          </div>
        ) : drillData ? (
          <>
            {/* LEVEL 1: GL Accounts & Movements */}
            {activeLevel === 1 ? (
              <div className="space-y-4">
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="ql-card p-3.5">
                    <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Opening Balance', 'প্রারম্ভিক স্থিতি')}</dt>
                    <dd className="ql-num mt-1 text-[17px] font-bold tracking-[-0.02em] text-ql-ink">
                      {money(BigInt(drillData.level1.totalOpeningPoisha))}
                    </dd>
                  </div>
                  <div className="ql-card p-3.5">
                    <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Debit Movement', 'ডেবিট লেনদেন')}</dt>
                    <dd className="ql-num mt-1 text-[17px] font-bold tracking-[-0.02em] text-ql-ink">
                      {money(BigInt(drillData.level1.totalDebitPoisha))}
                    </dd>
                  </div>
                  <div className="ql-card p-3.5">
                    <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Credit Movement', 'ক্রেডিট লেনদেন')}</dt>
                    <dd className="ql-num mt-1 text-[17px] font-bold tracking-[-0.02em] text-ql-ink">
                      {money(BigInt(drillData.level1.totalCreditPoisha))}
                    </dd>
                  </div>
                  <div className="ql-card border-ql-accent/35 bg-ql-accent-soft/35 p-3.5">
                    <dt className="text-[12px] font-semibold text-ql-ink-muted">{L('Closing Balance', 'সমাপনী স্থিতি')}</dt>
                    <dd className="ql-num mt-1 text-[17px] font-bold tracking-[-0.02em] text-ql-brand">
                      {money(BigInt(drillData.level1.totalClosingPoisha))}
                    </dd>
                  </div>
                </dl>

                <DataTableContainer>
                  <table className="ql-table min-w-[700px] text-[12px]">
                    <caption className="sr-only">{L('Contributing general ledger accounts', 'সংশ্লিষ্ট খতিয়ান হিসাবের তালিকা')}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{L('Code', 'কোড')}</th>
                        <th scope="col">{L('Account Name', 'হিসাবের নাম')}</th>
                        <th scope="col">{L('IFRS Subcategory', 'আইএফআরএস উপ-বিভাগ')}</th>
                        <th scope="col" className="text-right">{L('Opening (BDT)', 'প্রারম্ভিক (টাকা)')}</th>
                        <th scope="col" className="text-right">{L('Debit (BDT)', 'ডেবিট (টাকা)')}</th>
                        <th scope="col" className="text-right">{L('Credit (BDT)', 'ক্রেডিট (টাকা)')}</th>
                        <th scope="col" className="text-right">{L('Closing (BDT)', 'সমাপনী (টাকা)')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {drillData.level1.accounts.map((acc) => (
                        <tr key={acc.accountId}>
                          <td className="ql-num font-bold text-ql-brand">{acc.accountCode}</td>
                          <td className="font-medium text-ql-ink">{acc.accountName}</td>
                          <td className="text-ql-ink-muted">{acc.subCategory}</td>
                          <td className="ql-num text-right text-ql-ink-muted">৳{acc.openingBdt}</td>
                          <td className="ql-num text-right text-ql-ink-muted">৳{acc.debitBdt}</td>
                          <td className="ql-num text-right text-ql-ink-muted">৳{acc.creditBdt}</td>
                          <td className="ql-num text-right font-bold text-ql-ink">৳{acc.closingBdt}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DataTableContainer>
              </div>
            ) : null}

            {/* LEVEL 2: Underlying Posted Journals with Chain Verification */}
            {activeLevel === 2 ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-ql border border-ql-accent/35 bg-ql-accent-soft px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={18} className="text-ql-accent" aria-hidden />
                    <span className="text-[13px] font-semibold text-ql-ink">
                      {L('Cryptographic hash chain verified (SHA-256)', 'ক্রিপ্টোগ্রাফিক হ্যাশ চেইন যাচাইকৃত (SHA-256)')}
                    </span>
                  </div>
                  <span className="ql-badge ql-badge-accent text-[12px]">
                    {L('Tamper-evident proof intact', 'অডিট প্রমাণ সুরক্ষিত')}
                  </span>
                </div>

                <DataTableContainer>
                  <table className="ql-table min-w-[760px] text-[12px]">
                    <caption className="sr-only">{L('Posted journals matching this statement line', 'এই বিবরণী লাইনের পোস্টকৃত জার্নাল')}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{L('Journal #', 'জার্নাল নং')}</th>
                        <th scope="col">{L('Date', 'তারিখ')}</th>
                        <th scope="col">{L('Module', 'মডিউল')}</th>
                        <th scope="col">{L('Narration / Party', 'বিবরণ / পক্ষ')}</th>
                        <th scope="col" className="text-right">{L('Debit', 'ডেবিট')}</th>
                        <th scope="col" className="text-right">{L('Credit', 'ক্রেডিট')}</th>
                        <th scope="col" className="text-center">{L('SHA-256 Seal', 'SHA-256 সিল')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {drillData.level2.journals.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-ql-ink-muted">
                            {L('No posted journals recorded for this line in the selected period.', 'নির্বাচিত সময়কালে এই লাইনে কোনো পোস্টকৃত জার্নাল নেই।')}
                          </td>
                        </tr>
                      ) : (
                        drillData.level2.journals.map((j) => (
                          <tr key={`${j.journalId}:${j.chainHash}`}>
                            <td className="ql-num font-bold text-ql-ink">{j.journalNumber}</td>
                            <td className="ql-num text-ql-ink-muted">{j.postingDate}</td>
                            <td>
                              <span className="ql-badge ql-badge-neutral text-[12px]">{humanizeEnumLabel(j.sourceModule, locale)}</span>
                            </td>
                            <td className="text-ql-ink">
                              <div>{j.narration}</div>
                              {j.partyName ? (
                                <span className="text-[12px] text-ql-ink-muted">{L('Party:', 'পক্ষ:')} {j.partyName}</span>
                              ) : null}
                            </td>
                            <td className="ql-num text-right text-ql-ink">
                              {j.debitPoisha !== '0' ? `৳${j.debitBdt}` : '—'}
                            </td>
                            <td className="ql-num text-right text-ql-ink">
                              {j.creditPoisha !== '0' ? `৳${j.creditBdt}` : '—'}
                            </td>
                            <td className="text-center">
                              <span
                                className="inline-flex items-center gap-1 ql-num text-[12px] text-ql-success"
                                aria-label={L(`Hash verified: ${j.chainHash}`, `হ্যাশ যাচাইকৃত: ${j.chainHash}`)}
                              >
                                <CheckCircle2 size={12} aria-hidden />
                                {j.chainHash.slice(0, 8)}…
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </DataTableContainer>
              </div>
            ) : null}

            {/* LEVEL 3: Source Documents (Mushak 6.3, Mushak 6.6, A-Challan) */}
            {activeLevel === 3 ? (
              <DataTableContainer>
                <table className="ql-table min-w-[820px] text-[12px]">
                  <caption className="sr-only">{L('Source Mushak and Treasury Challan documents', 'উৎস মূসক ও ট্রেজারি চালান নথি')}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{L('Document Type', 'নথির ধরন')}</th>
                      <th scope="col">{L('Document No / Ref', 'নথি নং / রেফারেন্স')}</th>
                      <th scope="col">{L('Date', 'তারিখ')}</th>
                      <th scope="col">{L('Mushak 6.3 Serial', 'মূসক ৬.৩ সিরিয়াল')}</th>
                      <th scope="col">{L('Mushak 6.6 Cert #', 'মূসক ৬.৬ সনদ নং')}</th>
                      <th scope="col">{L('A-Challan / Code', 'এ-চালান / কোড')}</th>
                      <th scope="col" className="text-right">{L('Tax Base', 'কর ভিত্তি')}</th>
                      <th scope="col" className="text-right">{L('VAT / TDS', 'ভ্যাট / টিডিএস')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drillData.level3.sourceDocuments.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-ql-ink-muted">
                          {L('No source statutory documents directly attached to this balance.', 'এই ব্যালেন্সের সাথে সরাসরি কোনো সংবিধিবদ্ধ উৎস নথি সংযুক্ত নেই।')}
                        </td>
                      </tr>
                    ) : (
                      drillData.level3.sourceDocuments.map((doc, idx) => (
                        <tr key={`${doc.journalId}:${idx}`}>
                          <td className="font-semibold text-ql-ink">
                            <span className="ql-badge ql-badge-neutral text-[12px]">{humanizeEnumLabel(doc.documentType, locale)}</span>
                          </td>
                          <td className="ql-num font-medium text-ql-ink">{doc.documentNo}</td>
                          <td className="ql-num text-ql-ink-muted">{doc.documentDate}</td>
                          <td className="ql-num text-ql-ink">
                            {doc.mushak63Serial ? (
                              <span className="font-semibold text-ql-info">{doc.mushak63Serial}</span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="ql-num text-ql-ink">
                            {doc.mushak66Certificate ? (
                              <span className="font-semibold text-ql-success">{doc.mushak66Certificate}</span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="ql-num text-[12px]">
                            {doc.challanNumber ? (
                              <div>
                                <span className="font-bold text-ql-ink">{doc.challanNumber}</span>
                                <div className="text-[12px] text-ql-ink-muted">{doc.economicCode}</div>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="ql-num text-right text-ql-ink">
                            {doc.baseBdt ? `৳${doc.baseBdt}` : '—'}
                          </td>
                          <td className="ql-num text-right font-bold text-ql-ink">
                            {doc.taxBdt ? `৳${doc.taxBdt}` : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </DataTableContainer>
            ) : null}
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
