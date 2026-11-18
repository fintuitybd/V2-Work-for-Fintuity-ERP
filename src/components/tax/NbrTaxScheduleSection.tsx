import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Loader2, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { formatCount } from '../../core/money';
import { setupApi, type CompanyTaxRatesDto, type TaxScheduleRateItem } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../../pages/setup/setupUi';

export function NbrTaxScheduleSection({
  companyId,
  canManage,
  onSynced,
}: {
  companyId: string;
  canManage: boolean;
  onSynced?: () => Promise<void> | void;
}) {
  const { locale, numeralScript } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [data, setData] = useState<CompanyTaxRatesDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);
  const [showCustomImport, setShowCustomImport] = useState(false);
  const [customCsv, setCustomCsv] = useState('');
  const [sourceRef, setSourceRef] = useState('NBR SRO Update 2026');
  const [filterKind, setFilterKind] = useState<'ALL' | 'VAT' | 'VDS' | 'TDS'>('ALL');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await setupApi.taxRates(companyId);
      setData(res.taxRates);
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    } finally {
      setLoading(false);
    }
  }, [companyId, locale]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSyncLatest = async () => {
    if (!canManage) return;
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await setupApi.importLatestTaxRates(companyId, { createMissingTaxAccounts: true });
      setData(res.taxRates);
      const createdNote =
        res.activation.createdTaxAccounts.length > 0
          ? L(
              ` Auto-created GL tax accounts: ${res.activation.createdTaxAccounts.join(', ')}.`,
              ` স্বয়ংক্রিয়ভাবে তৈরি জিএল কর হিসাব: ${res.activation.createdTaxAccounts.join(', ')}।`,
            )
          : '';
      setNotice(
        L(
          `Synced latest NBR statutory tax & VAT rates (${res.taxRates.rates.length} rules) and enabled invoice & bill posting.${createdNote}`,
          `সর্বশেষ এনবিআর কর ও ভ্যাট হার (${formatCount(res.taxRates.rates.length, numeralScript)}টি নিয়ম) সিঙ্ক হয়েছে এবং চালান ও বিল পোস্টিং সক্রিয় হয়েছে।${createdNote}`,
        ),
      );
      await onSynced?.();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    } finally {
      setSyncing(false);
    }
  };

  const handleDownloadCsv = async () => {
    setError(null);
    try {
      const res = await setupApi.taxRatesTemplate(companyId);
      const blob = new Blob([res.content], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = res.filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    }
  };

  const handleUploadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const text = await file.text();
    setCustomCsv(text);
    setShowCustomImport(true);
  };

  const handleApplyCustomCsv = async () => {
    if (!canManage || !customCsv.trim()) return;
    setImportingCsv(true);
    setError(null);
    setNotice(null);
    try {
      const res = await setupApi.importCustomTaxRates(companyId, {
        csvContent: customCsv,
        sourceReference: sourceRef.trim() || 'Custom NBR SRO upload',
        autoActivatePolicies: true,
      });
      setData(res.taxRates);
      setShowCustomImport(false);
      setCustomCsv('');
      setNotice(
        L(
          `Applied ${res.updatedCount} custom SRO / NBR rate update(s).`,
          `${formatCount(res.updatedCount, numeralScript)}টি কাস্টম এসআরও / এনবিআর কর হার হালনাগাদ করা হয়েছে।`,
        ),
      );
      await onSynced?.();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    } finally {
      setImportingCsv(false);
    }
  };

  const filteredRates = useMemo<TaxScheduleRateItem[]>(() => {
    if (!data) return [];
    if (filterKind === 'ALL') return data.rates;
    return data.rates.filter((r) => r.kind === filterKind);
  }, [data, filterKind]);

  return (
    <section className="ql-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-ql-border pb-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="ql-terra-diamond" aria-hidden="true" />
            <span className="ql-terra-eyebrow">
              {L('Statutory Tax Schedule', 'বিধিবদ্ধ কর তফসিল')}
            </span>
            {data ? (
              <span className="ql-badge ql-badge-accent text-[12px]">
                <CheckCircle2 size={12} aria-hidden="true" />
                {data.feedStatus === 'LIVE_FEED'
                  ? L('Live NBR feed', 'লাইভ এনবিআর ফিড')
                  : data.feedStatus === 'CUSTOM_UPLOAD'
                    ? L('Custom SRO schedule', 'কাস্টম এসআরও তফসিল')
                    : L('NBR Ordinance 2026 baseline', 'এনবিআর অধ্যাদেশ ২০২৬')}
              </span>
            ) : null}
          </div>
          <h3 className="mt-1 text-[19px] font-semibold tracking-[-0.025em] text-ql-ink">
            {L('Live NBR Tax & VAT Rate Schedule', 'সক্রিয় এনবিআর কর ও ভ্যাট হারের তালিকা')}
          </h3>
          <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Import the latest NBR VAT, VDS, and Income Tax Act 2023 TDS rates in one click—no manual entry or form gates required. Statutory GL accounts are linked automatically.',
              'কোনো ম্যানুয়াল ফর্ম ছাড়াই এক ক্লিকে এনবিআরের সর্বশেষ ভ্যাট, ভিডিএস ও আয়কর আইন ২০২৩ টিডিএস হার আমদানি করুন এবং কর জিএল হিসাব স্বয়ংক্রিয়ভাবে যুক্ত করুন।',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage ? (
            <button
              type="button"
              onClick={() => void handleSyncLatest()}
              disabled={syncing || loading}
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
            >
              {syncing ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
              {syncing
                ? L('Syncing NBR rates…', 'এনবিআর হার সিঙ্ক হচ্ছে…')
                : L('Import Latest NBR Rates & Activate', 'সর্বশেষ এনবিআর হার আনুন ও সক্রিয় করুন')}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void handleDownloadCsv()}
            className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
          >
            <Download size={14} aria-hidden="true" />
            {L('Export CSV', 'CSV নামান')}
          </button>
          {canManage ? (
            <button
              type="button"
              onClick={() => setShowCustomImport((v) => !v)}
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
            >
              <Upload size={14} aria-hidden="true" />
              {L('Import SRO / Custom CSV', 'SRO / CSV ইমপোর্ট')}
            </button>
          ) : null}
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".csv,.tsv,.txt"
        className="hidden"
        onChange={(e) => void handleUploadFile(e)}
        aria-label={L('Upload custom tax rates CSV', 'কাস্টম কর হার CSV আপলোড করুন')}
      />

      {error ? <div className="mt-4"><ErrorBanner message={error} locale={locale} /></div> : null}
      {notice ? <div className="mt-4"><Notice message={notice} tone="success" /></div> : null}

      {showCustomImport && canManage ? (
        <div className="mt-4 rounded-xl border border-ql-border-strong bg-ql-surface-muted/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold text-ql-ink">
              <FileSpreadsheet size={15} className="text-ql-brand" aria-hidden="true" />
              {L('Import custom NBR SRO or company tax rate CSV', 'কাস্টম এনবিআর এসআরও বা কর হার CSV ইমপোর্ট')}
            </div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="ql-btn ql-btn-secondary px-3 py-1.5 text-[12.5px]"
            >
              <Upload size={13} aria-hidden="true" />
              {L('Choose .csv file', '.csv ফাইল নিন')}
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[12.5px] font-semibold text-ql-ink-muted">
              {L('SRO / Source reference', 'এসআরও / উৎস রেফারেন্স')}
              <input
                className="ql-input mt-1 min-h-10 text-[13px]"
                value={sourceRef}
                onChange={(e) => setSourceRef(e.target.value)}
                placeholder="SRO No. 188-AIN/2026"
              />
            </label>
          </div>
          <label className="block text-[12.5px] font-semibold text-ql-ink-muted">
            {L('CSV or pasted rows (header: kind,code,rate_percent,citation,status)', 'CSV বা পেস্ট করা সারি (kind,code,rate_percent,citation,status)')}
            <textarea
              rows={4}
              className="ql-textarea mt-1 text-[12.5px]"
              value={customCsv}
              onChange={(e) => setCustomCsv(e.target.value)}
              placeholder={'kind,code,rate_percent,citation,status\nVAT,STANDARD_15,15,"VAT & SD Act s.15",ACTIVE\nTDS,PROFESSIONAL_OR_TECHNICAL_SERVICES,10,"ITA 2023 s.90",ACTIVE'}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleApplyCustomCsv()}
              disabled={importingCsv || !customCsv.trim()}
              className="ql-btn ql-btn-primary px-4 py-2 text-[13px]"
            >
              {importingCsv ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={14} aria-hidden="true" />}
              {L('Apply Rates', 'হার প্রয়োগ করুন')}
            </button>
            <button
              type="button"
              onClick={() => setShowCustomImport(false)}
              className="ql-btn ql-btn-ghost px-3 py-2 text-[13px]"
            >
              {L('Cancel', 'বাতিল')}
            </button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="mt-4 space-y-2 py-4">
          <div className="ql-skeleton h-8 w-full" />
          <div className="ql-skeleton h-8 w-full" />
        </div>
      ) : data ? (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={L('Filter rates by tax kind', 'কর ধরন অনুযায়ী ফিল্টার')}>
              {(['ALL', 'VAT', 'VDS', 'TDS'] as const).map((kind) => {
                const count =
                  kind === 'ALL'
                    ? data.rates.length
                    : data.rates.filter((r) => r.kind === kind).length;
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setFilterKind(kind)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold transition ${
                      filterKind === kind
                        ? 'bg-ql-brand text-ql-brand-ink shadow-sm'
                        : 'border border-ql-border bg-ql-surface text-ql-ink-muted hover:border-ql-border-strong hover:text-ql-ink'
                    }`}
                  >
                    <span>{kind === 'ALL' ? L('All', 'সব') : kind}</span>
                    <span className={`ql-num text-[12px] ${filterKind === kind ? 'opacity-85' : 'text-ql-ink-subtle'}`}>
                      {formatCount(count, numeralScript)}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-ql-ink-muted">
              <span>{L('Effective', 'কার্যকর')}: <strong className="text-ql-ink">{data.effectiveFrom}</strong></span>
              <span>·</span>
              <span>{L('No-TIN TDS', 'টিআইএন-হীন টিডিএস')}: <strong className="ql-num text-ql-ink">+{data.noTinUpscaleBps / 100}%</strong></span>
              {data.policiesReady.outputVatAccountCode ? (
                <>
                  <span>·</span>
                  <span>
                    {L('Output/Input/VDS/TDS GL', 'জিএল হিসাব')}:{' '}
                    <strong className="ql-num text-ql-ink">
                      {[
                        data.policiesReady.outputVatAccountCode,
                        data.policiesReady.inputVatAccountCode,
                        data.policiesReady.vdsAccountCode,
                        data.policiesReady.tdsAccountCode,
                      ]
                        .filter(Boolean)
                        .join(' / ')}
                    </strong>
                  </span>
                </>
              ) : null}
            </div>
          </div>

          <div className="ql-sheet-container mt-3">
            <div className="ql-sheet-wrap">
              <table className="ql-sheet w-full min-w-[760px]">
                <caption className="sr-only">{L('NBR Tax and VAT statutory rates', 'এনবিআর কর ও ভ্যাট হারের তালিকা')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="w-16">{L('Tax', 'ধরন')}</th>
                    <th scope="col">{L('Category / Nature', 'শ্রেণি / প্রকৃতি')}</th>
                    <th scope="col" className="ql-sheet-num w-24">{L('Rate %', 'হার %')}</th>
                    <th scope="col" className="ql-sheet-num w-28">{L('No-TIN / PSR', 'টিআইএন-হীন')}</th>
                    <th scope="col">{L('Treasury Economic Code', 'ট্রেজারি কোড')}</th>
                    <th scope="col">{L('Statutory Citation', 'আইনি উদ্ধৃতি')}</th>
                    <th scope="col">{L('Source', 'উৎস')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRates.map((rate) => (
                    <tr key={`${rate.kind}:${rate.code}`}>
                      <td className="ql-sheet-cell-pad">
                        <span
                          className={`ql-badge text-[12px] ${
                            rate.kind === 'VAT'
                              ? 'ql-badge-brand'
                              : rate.kind === 'VDS'
                                ? 'ql-badge-accent'
                                : 'ql-badge-neutral'
                          }`}
                        >
                          {rate.kind}
                        </span>
                      </td>
                      <td className="ql-sheet-cell-pad">
                        <span className="block font-semibold text-ql-ink">
                          {locale === 'bn-BD' ? rate.labelBn : rate.labelEn}
                        </span>
                        <span className="block text-[12px] text-ql-ink-muted">{rate.code}</span>
                      </td>
                      <td className="ql-sheet-cell-pad ql-num text-right font-bold text-ql-ink">
                        {(rate.rateBps / 100).toFixed(2).replace(/\.00$/, '')}%
                      </td>
                      <td className="ql-sheet-cell-pad ql-num text-right text-ql-ink-muted">
                        {rate.kind === 'TDS' && typeof rate.noTinRateBps === 'number' && rate.noTinRateBps > 0
                          ? `${(rate.noTinRateBps / 100).toFixed(2).replace(/\.00$/, '')}%`
                          : '—'}
                      </td>
                      <td className="ql-sheet-cell-pad ql-num text-[12.5px] text-ql-ink-muted">
                        {rate.economicCode}
                      </td>
                      <td className="ql-sheet-cell-pad text-[12.5px] text-ql-ink-muted">
                        {rate.citation ?? '—'}
                      </td>
                      <td className="ql-sheet-cell-pad">
                        <span className={`ql-badge text-[12px] ${rate.isCustomized ? 'ql-badge-warn' : 'ql-badge-success'}`}>
                          {rate.isCustomized ? L('Custom SRO', 'কাস্টম এসআরও') : L('NBR Synced', 'এনবিআর')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
