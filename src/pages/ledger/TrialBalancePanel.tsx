import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, CheckCircle2, RefreshCw, Scale } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type { FiscalPeriod } from '../../setup/api';
import { ledgerApi, type TrialBalance, type TrialBalanceDrill } from '../../ledger/api';
import { DataTableContainer } from '../../components/ui/DataTable';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { formatDate, poishaToBdtString } from './ledgerUi';
import { formatTrialBalanceVerification } from './trialBalanceProof';

function Amount({ value }: { value: string }) {
  const poisha = BigInt(value);
  if (poisha === 0n) return <span className="text-ql-ink-subtle">—</span>;
  return <span className="ql-num">{poishaToBdtString(poisha)}</span>;
}

export function TrialBalancePanel({
  companyId,
  periods,
  refreshToken,
  onOpenJournal,
}: {
  companyId: string;
  periods: FiscalPeriod[];
  refreshToken: number;
  onOpenJournal: (journalId: string) => void;
}) {
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string): string => localized(locale, en, bn), [locale]);
  const defaultPeriod = periods.find((period) => period.status === 'OPEN') ?? periods[0];
  const [periodId, setPeriodId] = useState(defaultPeriod?.id ?? '');
  const [trialBalance, setTrialBalance] = useState<TrialBalance | null>(null);
  const [drill, setDrill] = useState<TrialBalanceDrill | null>(null);
  const [drillAccountId, setDrillAccountId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    setPeriodId(defaultPeriod?.id ?? '');
    setTrialBalance(null);
    setDrill(null);
    setDrillAccountId(null);
    setError(null);
  }, [companyId, defaultPeriod?.id]);

  const load = useCallback(async () => {
    if (!periodId) return;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const response = await ledgerApi.trialBalance(companyId, { periodId });
      if (requestSeqRef.current !== seq) return;
      setTrialBalance(response.trialBalance);
      if (drillAccountId) {
        const selectedDrill = await ledgerApi.trialBalanceAccount(companyId, drillAccountId, { periodId });
        if (requestSeqRef.current !== seq) return;
        setDrill(selectedDrill);
      }
    } catch (caught) {
      if (requestSeqRef.current !== seq) return;
      setTrialBalance(null);
      setDrill(null);
      setError(apiErrorMessage(caught, locale));
    } finally {
      if (requestSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [companyId, drillAccountId, locale, periodId]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  const totals = trialBalance?.totals;
  const selectedPeriod = useMemo(() => periods.find((period) => period.id === periodId), [periodId, periods]);
  const verification = useMemo(
    () =>
      trialBalance && totals && !error
        ? formatTrialBalanceVerification({
            generatedAt: trialBalance.generatedAt,
            differencePoisha: totals.differencePoisha,
            balanced: trialBalance.balanced,
            locale,
            money,
          })
        : null,
    [error, locale, money, totals, trialBalance],
  );

  const openDrill = async (accountId: string): Promise<void> => {
    setDrillAccountId(accountId);
    setError(null);
    try {
      setDrill(await ledgerApi.trialBalanceAccount(companyId, accountId, { periodId }));
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.025em] text-ql-ink">
            {L('Trial balance — account-level proof', 'রেওয়ামিল — হিসাব-স্তরের প্রমাণ')}
          </h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Opening, period movement and closing balances are derived only from posted journals, including linked reversals. Debits must equal credits.',
              'উদ্বোধনী, মেয়াদের চলাচল এবং সমাপনী ব্যালেন্স শুধুমাত্র পোস্ট করা জার্নাল থেকে তৈরি হয়, লিংকড রিভার্সালসহ। ডেবিট ও ক্রেডিট সমান হতে হবে।',
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[12px] font-semibold text-ql-ink-muted">
            <span className="sr-only">{L('Accounting period', 'হিসাবকাল')}</span>
            <select value={periodId} onChange={(event) => setPeriodId(event.target.value)} className="ql-select min-h-11 text-[13px]">
              {periods.map((period) => (
                <option key={period.id} value={period.id}>
                  {period.code} — {humanizeEnumLabel(period.status, locale)}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => void load()} disabled={loading} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
            <RefreshCw size={14} aria-hidden className={loading ? 'animate-spin' : ''} /> {L('Refresh', 'রিফ্রেশ')}
          </button>
        </div>
      </div>

      {error ? <ErrorBanner message={error} locale={locale} /> : null}
      {loading && !trialBalance ? (
        <div className="ql-apple-card p-5 space-y-3" role="status" aria-label={L('Loading trial balance', 'রেওয়ামিল লোড হচ্ছে')}>
          <div className="ql-skeleton h-6 w-52" />
          <div className="ql-skeleton h-10 w-full" />
          <div className="ql-skeleton h-10 w-full" />
          <div className="ql-skeleton h-10 w-full" />
        </div>
      ) : null}
      {!loading && !trialBalance && !error ? (
        <Notice message={L('Choose a period to load the trial balance.', 'রেওয়ামিল দেখতে একটি হিসাবকাল নির্বাচন করুন।')} />
      ) : null}

      {trialBalance && totals && verification ? (
        <>
          <div className="rounded-ql border border-ql-border bg-ql-surface p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`ql-badge ${verification.balanced ? 'ql-badge-success' : 'ql-badge-danger'}`}>
                  {verification.balanced ? <CheckCircle2 size={12} aria-hidden /> : <AlertTriangle size={12} aria-hidden />}
                  {verification.balanced
                    ? L('Debits equal credits', 'ডেবিট ও ক্রেডিট সমান')
                    : L('Out of balance', 'অসামঞ্জস্য')}
                </span>
                <span className="ql-badge ql-badge-neutral">
                  <Scale size={12} aria-hidden />
                  {selectedPeriod ? selectedPeriod.label : `${formatDate(trialBalance.from, locale)} – ${formatDate(trialBalance.to, locale)}`}
                </span>
              </div>
              <Link
                to="/app/close"
                className="text-[12px] font-semibold text-ql-brand hover:text-ql-accent hover:underline"
              >
                {L('Check close readiness separately', 'সমাপনী প্রস্তুতি আলাদাভাবে দেখুন')}
              </Link>
            </div>
            <p className="ql-num text-[13px] font-medium text-ql-ink">{verification.sentence}</p>
            <p className="text-[12px] text-ql-ink-muted">
              {L(
                'Trial balance equality applies only to the selected period above. Period close readiness is evaluated separately in Close & controls.',
                'রেওয়ামিলের সমতা শুধুমাত্র নির্বাচিত হিসাবকালের জন্য প্রযোজ্য। হিসাবকাল সমাপনের প্রস্তুতি সমাপনী ও নিয়ন্ত্রণ অংশে আলাদাভাবে যাচাই করা হয়।',
              )}
            </p>
          </div>

          <DataTableContainer>
            <table className="ql-table min-w-[900px]">
              <caption className="sr-only">{L('Trial balance by account', 'হিসাব অনুযায়ী রেওয়ামিল')}</caption>
              <thead>
                <tr>
                  <th scope="col" className="text-left">{L('Code', 'কোড')}</th>
                  <th scope="col" className="text-left">{L('Account', 'হিসাব')}</th>
                  <th scope="col" className="text-right">{L('Opening Dr', 'উদ্বোধনী ডেবিট')}</th>
                  <th scope="col" className="text-right">{L('Opening Cr', 'উদ্বোধনী ক্রেডিট')}</th>
                  <th scope="col" className="text-right">{L('Period Dr', 'মেয়াদ ডেবিট')}</th>
                  <th scope="col" className="text-right">{L('Period Cr', 'মেয়াদ ক্রেডিট')}</th>
                  <th scope="col" className="text-right">{L('Closing Dr', 'সমাপনী ডেবিট')}</th>
                  <th scope="col" className="text-right">{L('Closing Cr', 'সমাপনী ক্রেডিট')}</th>
                  <th scope="col" className="text-right">{L('Drill', 'ড্রিল')}</th>
                </tr>
              </thead>
              <tbody>
                {trialBalance.rows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="text-center text-ql-ink-muted">{L('No posted movements in this period.', 'এই মেয়াদে কোনো পোস্টেড লেনদেন নেই।')}</td>
                  </tr>
                ) : (
                  trialBalance.rows.map((row) => (
                    <tr key={row.accountId}>
                      <td className="ql-num font-medium text-ql-ink-muted">{row.accountCode}</td>
                      <td>
                        <button type="button" onClick={() => void openDrill(row.accountId)} className="text-left font-medium text-ql-ink hover:text-ql-accent hover:underline">
                          {localized(locale, row.accountNameEn, row.accountNameBn ?? row.accountNameEn)}
                        </button>
                        <span className="ml-2 text-[12px] text-ql-ink-subtle">{humanizeEnumLabel(row.accountType, locale)}</span>
                      </td>
                      <td className="text-right"><Amount value={row.openingDebitPoisha} /></td>
                      <td className="text-right"><Amount value={row.openingCreditPoisha} /></td>
                      <td className="text-right"><Amount value={row.periodDebitPoisha} /></td>
                      <td className="text-right"><Amount value={row.periodCreditPoisha} /></td>
                      <td className="text-right"><Amount value={row.closingDebitPoisha} /></td>
                      <td className="text-right"><Amount value={row.closingCreditPoisha} /></td>
                      <td className="text-right">
                        <button type="button" onClick={() => void openDrill(row.accountId)} className="inline-flex items-center gap-1 text-[12px] font-semibold text-ql-accent hover:underline">
                          {L('Lines', 'লাইন')} <ArrowUpRight size={12} aria-hidden />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="border-t-2 border-ql-brand bg-ql-brand text-ql-brand-ink">
                <tr>
                  <th scope="row" colSpan={2} className="px-3.5 py-3 text-right text-[12px] font-semibold opacity-90">{L('Totals', 'মোট')}</th>
                  <td className="ql-num px-3.5 py-3 text-right font-semibold">{poishaToBdtString(BigInt(totals.openingDebitPoisha))}</td>
                  <td className="ql-num px-3.5 py-3 text-right font-semibold">{poishaToBdtString(BigInt(totals.openingCreditPoisha))}</td>
                  <td className="ql-num px-3.5 py-3 text-right font-semibold">{poishaToBdtString(BigInt(totals.periodDebitPoisha))}</td>
                  <td className="ql-num px-3.5 py-3 text-right font-semibold">{poishaToBdtString(BigInt(totals.periodCreditPoisha))}</td>
                  <td className="ql-num px-3.5 py-3 text-right font-semibold">{poishaToBdtString(BigInt(totals.closingDebitPoisha))}</td>
                  <td className="ql-num px-3.5 py-3 text-right font-semibold">{poishaToBdtString(BigInt(totals.closingCreditPoisha))}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </DataTableContainer>

          {drill ? (
            <DataTableContainer
              header={
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-[16px] font-semibold text-ql-ink">
                      <span className="ql-num">{drill.account.accountCode}</span> — {drill.account.accountNameEn}
                    </h3>
                    <p className="mt-1 text-[12px] text-ql-ink-muted">
                      {L('Opening net', 'উদ্বোধনী নিট')}: <span className="ql-num font-medium text-ql-ink">{poishaToBdtString(BigInt(drill.account.openingNetPoisha))}</span> ·{' '}
                      {L('Closing net', 'সমাপনী নিট')}: <span className="ql-num font-medium text-ql-ink">{poishaToBdtString(BigInt(drill.account.closingNetPoisha))}</span>
                    </p>
                  </div>
                  <button type="button" onClick={() => { setDrill(null); setDrillAccountId(null); }} className="ql-btn ql-btn-ghost ql-btn-sm">
                    {L('Close drill-down', 'ড্রিল-ডাউন বন্ধ')}
                  </button>
                </div>
              }
            >
              <table className="ql-table min-w-[720px]">
                <caption className="sr-only">{L('Journal lines for the selected account', 'নির্বাচিত হিসাবের জার্নাল লাইন')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="text-left">{L('Date', 'তারিখ')}</th>
                    <th scope="col" className="text-left">{L('Journal', 'জার্নাল')}</th>
                    <th scope="col" className="text-left">{L('Narration', 'বিবরণ')}</th>
                    <th scope="col" className="text-right">{L('Debit', 'ডেবিট')}</th>
                    <th scope="col" className="text-right">{L('Credit', 'ক্রেডিট')}</th>
                    <th scope="col" className="text-right">{L('Running', 'চলমান')}</th>
                  </tr>
                </thead>
                <tbody>
                  {drill.lines.length === 0 ? (
                    <tr><td colSpan={6} className="text-center text-ql-ink-muted">{L('No posted lines for this account in the period.', 'এই মেয়াদে এই হিসাবে কোনো পোস্টেড লাইন নেই।')}</td></tr>
                  ) : (
                    drill.lines.map((line, index) => (
                      <tr key={`${line.journalId}-${line.lineNo}-${index}`}>
                        <td className="ql-num">{formatDate(line.postingDate, locale)}</td>
                        <td>
                          <button type="button" onClick={() => onOpenJournal(line.journalId)} className="ql-num font-semibold text-ql-accent hover:underline">
                            {line.journalNumber ?? line.journalId.slice(0, 8)}
                          </button>
                          {line.reversalJournalNumber ? (
                            <span className="ml-1 text-[12px] text-ql-danger">→ {line.reversalJournalNumber}</span>
                          ) : null}
                        </td>
                        <td className="text-ql-ink-muted">{line.narration}</td>
                        <td className="text-right"><Amount value={line.debitPoisha} /></td>
                        <td className="text-right"><Amount value={line.creditPoisha} /></td>
                        <td className="ql-num">{poishaToBdtString(BigInt(line.runningNetPoisha))}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </DataTableContainer>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export default TrialBalancePanel;
