import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileCheck2,
  Layers,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { ApiError } from '../../auth/api';
import { bankingApi, type MfsWebhookEvent, type PgwBatchReconciliationResult } from '../../banking/api';
import type { Locale } from '../../core/i18n';
import { applyRateBps, bdtToPoisha, formatPoisha, toBanglaDigits } from '../../core/money';
import { DataTableContainer } from '../../components/ui/DataTable';
import { Dialog } from '../../components/ui/Dialog';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { usePreferences } from '../../preferences/AppPreferences';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';
import { formatDate, todayIso } from './bankingUi';

export function walletAccountCodeForProvider(provider: string): string {
  switch (provider.toUpperCase().trim()) {
    case 'BKASH':
      return '1112';
    case 'NAGAD':
      return '1113';
    case 'SSLCOMMERZ':
    case 'AAMARPAY':
      return '1111';
    default:
      return '1112 / 1113';
  }
}

export function formatMfsWebhookError(caught: unknown, provider: string, locale: Locale): string {
  const upperProvider = provider.toUpperCase().trim() || 'MFS';
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  if (caught instanceof ApiError) {
    if (caught.code === 'INVALID_WEBHOOK_SIGNATURE') {
      return L(
        `Webhook rejected (INVALID_WEBHOOK_SIGNATURE): Wave 7A enforces fail-closed HMAC-SHA256 verification. Provide a valid hex or base64 HMAC-SHA256 signature computed from the exact JSON payload using ${upperProvider}_WEBHOOK_SECRET.`,
        `ওয়েবহুক প্রত্যাখ্যাত হয়েছে (INVALID_WEBHOOK_SIGNATURE): Wave 7A স্বাক্ষরবিহীন বা অমিল পেলোড গ্রহণ করে না। ${upperProvider}_WEBHOOK_SECRET দিয়ে সঠিক JSON পেলোডের hex বা base64 HMAC-SHA256 স্বাক্ষর দিন।`,
      );
    }
    if (caught.code === 'MFS_WEBHOOK_SECRET_NOT_CONFIGURED' || caught.code === 'WEBHOOK_SECRET_NOT_CONFIGURED') {
      return L(
        `Webhook secret not configured (${caught.code}): Configure ${upperProvider}_WEBHOOK_SECRET (or ${upperProvider}_WEBHOOK_SECRET_<COMPANY_ID>) in the server environment before verifying ${upperProvider} webhooks.`,
        `ওয়েবহুক সিক্রেট কনফিগার করা হয়নি (${caught.code}): ${upperProvider} ওয়েবহুক যাচাইয়ের আগে সার্ভার এনভায়রনমেন্টে ${upperProvider}_WEBHOOK_SECRET (বা ${upperProvider}_WEBHOOK_SECRET_<COMPANY_ID>) সেট করুন।`,
      );
    }
  }
  return apiErrorMessage(caught, locale);
}

function safeParsePositivePoisha(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!trimmed) return 0n;
  try {
    const parsed = bdtToPoisha(trimmed);
    return parsed >= 0n ? parsed : null;
  } catch {
    return null;
  }
}

export function MfsSettlementStudioPanel({
  companyId,
  canPost,
  refreshKey,
  onChanged,
}: {
  companyId: string;
  canPost: boolean;
  refreshKey: number;
  onChanged: () => void;
}) {
  const { locale, money } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);

  const [events, setEvents] = useState<MfsWebhookEvent[]>([]);
  const [providerFilter, setProviderFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modal states
  const [showSimulateModal, setShowSimulateModal] = useState(false);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [batchResult, setBatchResult] = useState<PgwBatchReconciliationResult | null>(null);

  // Simulation form
  const [simProvider, setSimProvider] = useState<'BKASH' | 'NAGAD' | 'SSLCOMMERZ' | 'AAMARPAY'>('BKASH');
  const [simTrxId, setSimTrxId] = useState(`TRX${Date.now().toString().slice(-8)}`);
  const [simInvoiceId, setSimInvoiceId] = useState('');
  const [simAmount, setSimAmount] = useState('1000.00');
  const [simMdrBps, setSimMdrBps] = useState('150');
  const [simSignature, setSimSignature] = useState('');

  // PGW Batch form
  const [batchProvider, setBatchProvider] = useState<'SSLCOMMERZ' | 'AAMARPAY'>('SSLCOMMERZ');
  const [batchRef, setBatchRef] = useState(`BATCH-${Date.now().toString().slice(-6)}`);
  const [batchDate, setBatchDate] = useState(todayIso());
  const [batchSignature, setBatchSignature] = useState('');
  const [batchTransactionsText, setBatchTransactionsText] = useState(
    JSON.stringify(
      [
        { externalTrxId: `SSL-${Date.now()}-01`, amount: '2500.00', mdrFeeBps: 250 },
        { externalTrxId: `SSL-${Date.now()}-02`, amount: '5000.00', mdrFeeBps: 250 },
      ],
      null,
      2,
    ),
  );

  const loadEvents = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await bankingApi.mfsWebhooks(companyId, {
        provider: providerFilter !== 'ALL' ? providerFilter : undefined,
        limit: 100,
      });
      setEvents(response.events);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, providerFilter]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents, refreshKey]);

  // Aggregate stats
  const totals = useMemo(() => {
    let totalGross = 0n;
    let totalMdr = 0n;
    let totalNet = 0n;
    for (const event of events) {
      totalGross += BigInt(event.grossAmountPoisha);
      totalMdr += BigInt(event.mdrFeePoisha);
      totalNet += BigInt(event.netSettledPoisha);
    }
    return {
      grossBdt: money(totalGross),
      mdrBdt: money(totalMdr),
      netBdt: money(totalNet),
      count: events.length,
    };
  }, [events, money]);

  // Live simulation split preview (BigInt poisha math, zero float drift)
  const simPreview = useMemo(() => {
    const grossPoisha = safeParsePositivePoisha(simAmount) ?? 0n;
    const parsedBps = Number.parseInt(simMdrBps, 10);
    const bps = Number.isFinite(parsedBps) && parsedBps >= 0 ? parsedBps : 0;
    const mdrPoisha = applyRateBps(grossPoisha, bps, 'HALF_UP');
    const netPoisha = grossPoisha - mdrPoisha;
    return {
      gross: formatPoisha(grossPoisha, { locale, showSymbol: false }),
      mdr: formatPoisha(mdrPoisha, { locale, showSymbol: false }),
      net: formatPoisha(netPoisha, { locale, showSymbol: false }),
      bps,
      isValid: safeParsePositivePoisha(simAmount) !== null && grossPoisha > 0n,
    };
  }, [simAmount, simMdrBps, locale]);

  const handleSimulateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = safeParsePositivePoisha(simAmount);
    if (!simTrxId.trim() || parsedAmount === null || parsedAmount <= 0n) {
      setModalError(
        L(
          'Please provide a valid transaction ID and positive BDT amount.',
          'অনুগ্রহ করে বৈধ ট্রানজেকশন আইডি এবং ধনাত্মক টাকার পরিমাণ প্রদান করুন।',
        ),
      );
      return;
    }
    const parsedBps = Number.parseInt(simMdrBps, 10);
    setBusy(true);
    setError(null);
    setModalError(null);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {
        externalTrxId: simTrxId.trim(),
        amount: simAmount.trim(),
        mdrFeeBps: Number.isFinite(parsedBps) && parsedBps >= 0 ? parsedBps : 150,
        valueDate: todayIso(),
      };
      if (simInvoiceId.trim()) {
        payload.invoiceId = simInvoiceId.trim();
      }
      const headers: Record<string, string> = simSignature.trim()
        ? { 'x-signature': simSignature.trim() }
        : {};

      const res = await bankingApi.simulateMfsWebhook(companyId, simProvider.toLowerCase(), payload, headers);
      const walletCode = walletAccountCodeForProvider(res.event.provider || simProvider);
      const walletCodeBn = toBanglaDigits(walletCode);
      setNotice(
        L(
          `Webhook processed! ${simProvider} ${res.event.externalTrxId} settled. Net BDT ${res.event.netSettledBdt} into Account ${walletCode}, MDR BDT ${res.event.mdrFeeBdt} into Account 5190, Gross AR BDT ${res.event.grossAmountBdt} cleared from Account 1120.`,
          `ওয়েবহুক সম্পন্ন হয়েছে! ${simProvider} ${res.event.externalTrxId} সমন্বয় হয়েছে। নিট ${res.event.netSettledBdt} টাকা অ্যাকাউন্ট ${walletCodeBn}-এ, এমডিআর ${res.event.mdrFeeBdt} টাকা অ্যাকাউন্ট ৫১৯০-তে এবং মোট প্রাপ্য ${res.event.grossAmountBdt} টাকা অ্যাকাউন্ট ১১২০ থেকে সমন্বয় হয়েছে।`,
        ),
      );
      setShowSimulateModal(false);
      setSimSignature('');
      setSimTrxId(`TRX${Date.now().toString().slice(-8)}`);
      await loadEvents();
      onChanged();
    } catch (caught) {
      const message = formatMfsWebhookError(caught, simProvider, locale);
      setModalError(message);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const handleRunBatchReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setModalError(null);
    setNotice(null);
    setBatchResult(null);
    try {
      let parsedTransactions: Array<{
        externalTrxId: string;
        amount?: string;
        mdrFeeBps?: number;
        invoiceId?: string;
        signature?: string;
      }>;
      try {
        parsedTransactions = JSON.parse(batchTransactionsText);
        if (!Array.isArray(parsedTransactions) || parsedTransactions.length === 0) {
          throw new Error(L('Transactions must be a non-empty JSON array.', 'লেনদেন অবশ্যই একটি অ-খালি JSON অ্যারে হতে হবে।'));
        }
      } catch (err) {
        throw new Error(
          L(
            `Invalid JSON in transactions list: ${err instanceof Error ? err.message : String(err)}`,
            `লেনদেনের তালিকায় অবৈধ JSON: ${err instanceof Error ? err.message : String(err)}`,
          ),
          { cause: err },
        );
      }

      const res = await bankingApi.reconcilePgwBatch(companyId, {
        provider: batchProvider,
        batchReference: batchRef.trim(),
        settlementDate: batchDate,
        ...(batchSignature.trim() ? { signature: batchSignature.trim() } : {}),
        transactions: parsedTransactions,
      });

      setBatchResult(res.result);
      setNotice(
        L(
          `PGW Batch reconciled! ${res.result.reconciledCount} transactions posted with MDR fee split, ${res.result.replayedCount} replayed.`,
          `পিজিডব্লিউ ব্যাচ সমন্বয় সম্পন্ন! এমডিআর ফি বিভাজনসহ ${res.result.reconciledCount}টি লেনদেন পোস্ট হয়েছে, ${res.result.replayedCount}টি রিপ্লে হয়েছে।`,
        ),
      );
      await loadEvents();
      onChanged();
    } catch (caught) {
      const message = formatMfsWebhookError(caught, batchProvider, locale);
      setModalError(message);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const providerBadge = (provider: string) => {
    switch (provider) {
      case 'BKASH':
        return <span className="ql-badge ql-badge-brand">bKash</span>;
      case 'NAGAD':
        return <span className="ql-badge ql-badge-warning">Nagad</span>;
      case 'SSLCOMMERZ':
        return <span className="ql-badge ql-badge-info">SSLCommerz</span>;
      case 'AAMARPAY':
        return <span className="ql-badge ql-badge-success">AamarPay</span>;
      default:
        return <span className="ql-badge ql-badge-neutral">{humanizeEnumLabel(provider, locale)}</span>;
    }
  };

  return (
    <div className="space-y-6">
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      {/* Metric Cards Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">
                {L('Gross Collections (1120 AR)', 'মোট সংগ্রহ (১১২০ প্রাপ্য)')}
              </p>
              <p className="ql-num mt-1.5 text-[22px] font-semibold tracking-tight text-ql-ink">{totals.grossBdt}</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand" aria-hidden="true">
              <Wallet size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L('Trade AR (1120) cleared on settlement', 'নিষ্পত্তিতে বাণিজ্যিক প্রাপ্য (১১২০) সমন্বিত')}
          </p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-warning">
                {L('MDR Fee Expense (5190)', 'এমডিআর ফি ব্যয় (৫১৯০)')}
              </p>
              <p className="ql-num mt-1.5 text-[22px] font-semibold tracking-tight text-ql-warning">{totals.mdrBdt}</p>
            </div>
            <span className="ql-badge ql-badge-warning shrink-0">
              {L('IFRS 18 Opex', 'IFRS 18 অপেক্স')}
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L('Merchant gateway deduction', 'মার্চেন্ট গেটওয়ে কর্তন')}
          </p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-success">
                {L('Net Settled (1112 / 1113 / 1111)', 'নিট নিষ্পত্তি (১১১২ / ১১১৩ / ১১১১)')}
              </p>
              <p className="ql-num mt-1.5 text-[22px] font-semibold tracking-tight text-ql-success">{totals.netBdt}</p>
            </div>
            <span className="ql-badge ql-badge-success shrink-0">
              {L('MFS Wallet', 'এমএফএস ওয়ালেট')}
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L('Deposited to bKash (1112), Nagad (1113), or PGW Bank (1111)', 'বিকাশ (১১১২), নগদ (১১১৩) বা পিজিডব্লিউ ব্যাংকে (১১১১) জমা')}
          </p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-accent">
                {L('HMAC-SHA256 Authenticated', 'HMAC-SHA256 যাচাইকৃত')}
              </p>
              <p className="ql-num mt-1.5 text-[22px] font-semibold tracking-tight text-ql-ink">{totals.count}</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent" aria-hidden="true">
              <ShieldCheck size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L('Verified webhook transactions', 'যাচাইকৃত ওয়েবহুক লেনদেন')}
          </p>
        </div>
      </div>

      {/* Settlement Workspace Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ql-border bg-ql-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Smartphone size={16} className="text-ql-ink-muted" />
          <label htmlFor="mfs-provider-filter" className="text-[13px] font-semibold text-ql-ink">
            {L('Provider Filter:', 'প্রোভাইডার ফিল্টার:')}
          </label>
          <select
            id="mfs-provider-filter"
            className="ql-select text-[13px]"
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
          >
            <option value="ALL">{L('All Providers', 'সকল প্রোভাইডার')}</option>
            <option value="BKASH">{L('bKash Merchant', 'বিকাশ মার্চেন্ট')}</option>
            <option value="NAGAD">{L('Nagad Merchant', 'নগদ মার্চেন্ট')}</option>
            <option value="SSLCOMMERZ">{L('SSLCommerz PGW', 'SSLCommerz পিজিডব্লিউ')}</option>
            <option value="AAMARPAY">{L('AamarPay PGW', 'AamarPay পিজিডব্লিউ')}</option>
          </select>
          <button
            type="button"
            className="ql-btn ql-btn-secondary min-h-9 text-xs"
            onClick={loadEvents}
            disabled={loading}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> {L('Refresh', 'রিফ্রেশ')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPost ? (
            <>
              <button
                type="button"
                className="ql-btn ql-btn-secondary min-h-9 text-[13px]"
                onClick={() => {
                  setModalError(null);
                  setShowBatchModal(true);
                }}
              >
                <Layers size={14} /> {L('PGW Batch Settlement', 'পিজিডব্লিউ ব্যাচ নিষ্পত্তি')}
              </button>
              <button
                type="button"
                className="ql-btn ql-btn-primary min-h-9 text-[13px]"
                onClick={() => {
                  setModalError(null);
                  setShowSimulateModal(true);
                }}
              >
                <Plus size={14} /> {L('Ingest / Test Webhook', 'ওয়েবহুক ইনজেস্ট / পরীক্ষা')}
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* Events Table */}
      <section className="ql-apple-card overflow-hidden">
        <div className="ql-card-header">
          <div>
            <h2 className="text-base font-semibold text-ql-ink">
              {L('MFS & Payment Gateway Collections', 'এমএফএস ও পেমেন্ট গেটওয়ে সংগ্রহ')}
            </h2>
          </div>
          <span className="ql-num text-xs text-ql-ink-muted">
            {L(`${events.length} transactions recorded`, `${events.length}টি লেনদেন নথিভুক্ত`)}
          </span>
        </div>

        {loading && events.length === 0 ? (
          <div className="space-y-3 p-6" aria-busy="true" aria-label={L('Loading transactions', 'লেনদেন লোড হচ্ছে')}>
            <div className="ql-skeleton h-9 w-full" />
            <div className="ql-skeleton h-9 w-5/6" />
            <div className="ql-skeleton h-9 w-4/5" />
          </div>
        ) : events.length === 0 ? (
          <div className="p-8 text-center text-sm text-ql-ink-muted">
            <p>
              {L(
                'No webhook collections recorded yet. Webhooks from bKash & Nagad will automatically post here.',
                'এখনও কোনো ওয়েবহুক সংগ্রহ নথিভুক্ত হয়নি। বিকাশ ও নগদ থেকে ওয়েবহুক স্বয়ংক্রিয়ভাবে এখানে পোস্ট হবে।',
              )}
            </p>
          </div>
        ) : (
          <DataTableContainer>
            <table className="ql-table w-full min-w-[960px] text-left text-xs">
              <caption className="sr-only">
                {L('MFS and payment gateway settlement webhook ledger', 'এমএফএস ও পেমেন্ট গেটওয়ে নিষ্পত্তি ওয়েবহুক তালিকা')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{L('Provider', 'প্রোভাইডার')}</th>
                  <th scope="col">{L('External Trx ID', 'বাহ্যিক ট্রানজেকশন আইডি')}</th>
                  <th scope="col">{L('Invoice / Reference', 'ইনভয়েস / রেফারেন্স')}</th>
                  <th scope="col" className="text-right">{L('Gross AR (1120)', 'মোট প্রাপ্য (১১২০)')}</th>
                  <th scope="col" className="text-right">{L('MDR Fee (5190)', 'এমডিআর ফি (৫১৯০)')}</th>
                  <th scope="col" className="text-right">{L('Net Settled (1112/1113/1111)', 'নিট নিষ্পত্তি (১১১২/১১১৩/১১১১)')}</th>
                  <th scope="col">{L('HMAC Auth', 'HMAC যাচাই')}</th>
                  <th scope="col">{L('GL Posting', 'জিএল পোস্টিং')}</th>
                  <th scope="col">{L('Processed At', 'প্রক্রিয়াকরণের সময়')}</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id}>
                    <td>{providerBadge(event.provider)}</td>
                    <td className="ql-num font-medium text-ql-ink">{event.externalTrxId}</td>
                    <td>
                      {event.invoiceNumber ? (
                        <div>
                          <span className="font-semibold text-ql-ink">{event.invoiceNumber}</span>
                          {event.customerName ? (
                            <span className="block text-xs text-ql-ink-muted">{event.customerName}</span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-ql-ink-muted">
                          {L('Direct wallet deposit', 'সরাসরি ওয়ালেট জমা')}
                        </span>
                      )}
                    </td>
                    <td className="ql-num text-right font-medium text-ql-ink">
                      {event.grossAmountBdt}
                    </td>
                    <td className="ql-num text-right text-ql-warning">
                      <span className="font-semibold">{event.mdrFeeBdt}</span>
                      <span className="ml-1 text-xs text-ql-ink-muted">({event.mdrFeeBps} bps)</span>
                    </td>
                    <td className="ql-num text-right font-semibold text-ql-success">
                      {event.netSettledBdt}
                    </td>
                    <td>
                      {event.signatureVerified ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-ql-success">
                          <CheckCircle2 size={13} /> {L('Verified', 'যাচাইকৃত')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-ql-warning">
                          {L('Unverified', 'অযাচাইকৃত')}
                        </span>
                      )}
                    </td>
                    <td>
                      {event.journalId ? (
                        <span className="ql-badge ql-badge-neutral text-xs">
                          {L('3-Line Journal', '৩-লাইনের জার্নাল')}
                        </span>
                      ) : (
                        <span className="text-ql-ink-muted">—</span>
                      )}
                    </td>
                    <td className="ql-num text-xs text-ql-ink-muted">
                      {formatDate(event.processedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        )}
      </section>

      {/* Modal: Simulate / Test Ingest MFS Webhook */}
      <Dialog
        open={showSimulateModal}
        onClose={() => {
          setShowSimulateModal(false);
          setModalError(null);
        }}
        title={L('Test / Ingest MFS Webhook', 'এমএফএস ওয়েবহুক পরীক্ষা / ইনজেস্ট')}
        description={L(
          'Fail-closed HMAC-SHA256 verification enforced — unsigned or mismatched payloads are rejected.',
          'ফেইল-ক্লোজড HMAC-SHA256 যাচাই বাধ্যতামূলক — স্বাক্ষরবিহীন বা অমিল পেলোড প্রত্যাখ্যাত হবে।',
        )}
        size="lg"
        closeLabel={L('Close dialog', 'ডায়ালগ বন্ধ করুন')}
        footer={
          <>
            <button
              type="button"
              className="ql-btn ql-btn-secondary min-h-9"
              onClick={() => {
                setShowSimulateModal(false);
                setModalError(null);
              }}
            >
              {L('Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              form="mfs-simulate-form"
              className="ql-btn ql-btn-primary min-h-9"
              disabled={busy}
            >
              <Send size={14} /> {L('Post Webhook', 'ওয়েবহুক পোস্ট করুন')}
            </button>
          </>
        }
      >
        <form id="mfs-simulate-form" onSubmit={handleSimulateWebhook} className="space-y-4">
          {modalError ? <ErrorBanner message={modalError} /> : null}
          <Field label={L('MFS Provider', 'এমএফএস প্রোভাইডার')}>
            <select
              className={INPUT_CLASS}
              value={simProvider}
              onChange={(e) => setSimProvider(e.target.value as 'BKASH' | 'NAGAD' | 'SSLCOMMERZ' | 'AAMARPAY')}
            >
              <option value="BKASH">{L('bKash Merchant', 'বিকাশ মার্চেন্ট')}</option>
              <option value="NAGAD">{L('Nagad Merchant', 'নগদ মার্চেন্ট')}</option>
              <option value="SSLCOMMERZ">{L('SSLCommerz Gateway', 'SSLCommerz গেটওয়ে')}</option>
              <option value="AAMARPAY">{L('AamarPay Gateway', 'AamarPay গেটওয়ে')}</option>
            </select>
          </Field>

          <Field label={L('External Transaction ID (TrxID)', 'বাহ্যিক ট্রানজেকশন আইডি (TrxID)')}>
            <input
              type="text"
              className={`${INPUT_CLASS} ql-num`}
              value={simTrxId}
              onChange={(e) => setSimTrxId(e.target.value)}
              placeholder="e.g. 9M248SDF8"
              required
            />
          </Field>

          <Field label={L('Target Sales Invoice ID (Optional)', 'লক্ষ্য বিক্রয় ইনভয়েস আইডি (ঐচ্ছিক)')}>
            <input
              type="text"
              className={`${INPUT_CLASS} ql-num`}
              value={simInvoiceId}
              onChange={(e) => setSimInvoiceId(e.target.value)}
              placeholder={L('UUID of posted sales invoice to settle', 'সমন্বয়ের জন্য পোস্টকৃত বিক্রয় ইনভয়েসের UUID')}
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={L('Gross Amount (BDT)', 'মোট পরিমাণ (টাকা)')}>
              <input
                type="number"
                step="0.01"
                className={`${INPUT_CLASS} ql-num`}
                value={simAmount}
                onChange={(e) => setSimAmount(e.target.value)}
                required
              />
            </Field>
            <Field label={L('MDR Fee (Basis Points)', 'এমডিআর ফি (বেসিস পয়েন্ট)')}>
              <input
                type="number"
                className={`${INPUT_CLASS} ql-num`}
                value={simMdrBps}
                onChange={(e) => setSimMdrBps(e.target.value)}
                placeholder="150 for 1.5%"
                required
              />
            </Field>
          </div>

          <Field
            label={L(
              `HMAC-SHA256 Signature (X-Signature, required by server ${simProvider}_WEBHOOK_SECRET)`,
              `HMAC-SHA256 স্বাক্ষর (X-Signature, সার্ভারের ${simProvider}_WEBHOOK_SECRET অনুযায়ী)`,
            )}
          >
            <input
              type="text"
              className={`${INPUT_CLASS} ql-num text-xs`}
              value={simSignature}
              onChange={(e) => setSimSignature(e.target.value)}
              placeholder={L('sha256=<hex> or base64 HMAC of raw JSON payload', 'মূল JSON পেলোডের sha256=<hex> বা base64 HMAC')}
            />
          </Field>

          <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3 text-xs">
            <p className="font-semibold text-ql-ink">
              {L('Live Settlement Split:', 'তাৎক্ষণিক নিষ্পত্তি বিভাজন:')}
            </p>
            <div className="mt-2 space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-ql-ink-muted">
                  {L('Gross AR Settled (1120):', 'মোট প্রাপ্য সমন্বয় (১১২০):')}
                </span>
                <span className="ql-num font-semibold text-ql-ink">BDT {simPreview.gross}</span>
              </div>
              <div className="flex justify-between gap-2 text-ql-warning">
                <span>
                  {L(`- MDR Charge (5190 @ ${simPreview.bps} bps):`, `- এমডিআর চার্জ (৫১৯০ @ ${simPreview.bps} bps):`)}
                </span>
                <span className="ql-num font-semibold">BDT {simPreview.mdr}</span>
              </div>
              <div className="flex justify-between gap-2 border-t border-ql-border pt-1 text-ql-success">
                <span className="font-bold">
                  {L(
                    `= Net Wallet Settled (${walletAccountCodeForProvider(simProvider)}):`,
                    `= নিট ওয়ালেট জমা (${toBanglaDigits(walletAccountCodeForProvider(simProvider))}):`,
                  )}
                </span>
                <span className="ql-num font-bold">BDT {simPreview.net}</span>
              </div>
            </div>
          </div>
        </form>
      </Dialog>

      {/* Modal: PGW Batch Settlement Reconciliation */}
      <Dialog
        open={showBatchModal}
        onClose={() => {
          setShowBatchModal(false);
          setBatchResult(null);
          setModalError(null);
        }}
        title={L('SSLCommerz / AamarPay Batch Reconciliation', 'SSLCommerz / AamarPay ব্যাচ সমন্বয়')}
        description={L(
          'Reconcile gateway settlement batch with automatic MDR fee split and fail-closed HMAC verification',
          'স্বয়ংক্রিয় এমডিআর ফি বিভাজন ও ফেইল-ক্লোজড HMAC যাচাইসহ গেটওয়ে ব্যাচ সমন্বয় করুন',
        )}
        size="2xl"
        closeLabel={L('Close dialog', 'ডায়ালগ বন্ধ করুন')}
        footer={
          batchResult ? (
            <button
              type="button"
              className="ql-btn ql-btn-primary min-h-9"
              onClick={() => {
                setShowBatchModal(false);
                setBatchResult(null);
                setModalError(null);
              }}
            >
              {L('Done', 'সম্পন্ন')}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="ql-btn ql-btn-secondary min-h-9"
                onClick={() => {
                  setShowBatchModal(false);
                  setBatchResult(null);
                  setModalError(null);
                }}
              >
                {L('Cancel', 'বাতিল')}
              </button>
              <button
                type="submit"
                form="mfs-batch-form"
                className="ql-btn ql-btn-primary min-h-9"
                disabled={busy}
              >
                <FileCheck2 size={14} /> {L('Run Batch Reconciliation', 'ব্যাচ সমন্বয় চালান')}
              </button>
            </>
          )
        }
      >
        {batchResult ? (
          <div className="rounded-xl border border-ql-success/30 bg-ql-success-soft/30 p-4">
            <div className="flex items-center gap-2 text-ql-success">
              <CheckCircle2 size={18} />
              <span className="font-bold">
                {L('Batch Reconciled Successfully', 'ব্যাচ সফলভাবে সমন্বয় হয়েছে')}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div>
                <p className="text-ql-ink-muted">{L('Batch Reference', 'ব্যাচ রেফারেন্স')}</p>
                <p className="ql-num font-bold text-ql-ink">{batchResult.batchReference}</p>
              </div>
              <div>
                <p className="text-ql-ink-muted">{L('Gross AR (1120)', 'মোট প্রাপ্য (১১২০)')}</p>
                <p className="ql-num font-bold text-ql-ink">BDT {batchResult.totalGrossBdt}</p>
              </div>
              <div>
                <p className="text-ql-ink-muted">{L('MDR Fees (5190)', 'এমডিআর ফি (৫১৯০)')}</p>
                <p className="ql-num font-bold text-ql-warning">BDT {batchResult.totalMdrFeeBdt}</p>
              </div>
              <div>
                <p className="text-ql-ink-muted">
                  {L(
                    `Net Settled (${walletAccountCodeForProvider(batchResult.provider)})`,
                    `নিট নিষ্পত্তি (${toBanglaDigits(walletAccountCodeForProvider(batchResult.provider))})`,
                  )}
                </p>
                <p className="ql-num font-bold text-ql-success">BDT {batchResult.totalNetSettledBdt}</p>
              </div>
            </div>
          </div>
        ) : (
          <form id="mfs-batch-form" onSubmit={handleRunBatchReconcile} className="space-y-4">
            {modalError ? <ErrorBanner message={modalError} /> : null}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label={L('Gateway Provider', 'গেটওয়ে প্রোভাইডার')}>
                <select
                  className={INPUT_CLASS}
                  value={batchProvider}
                  onChange={(e) => setBatchProvider(e.target.value as 'SSLCOMMERZ' | 'AAMARPAY')}
                >
                  <option value="SSLCOMMERZ">SSLCommerz</option>
                  <option value="AAMARPAY">AamarPay</option>
                </select>
              </Field>
              <Field label={L('Batch Reference', 'ব্যাচ রেফারেন্স')}>
                <input
                  type="text"
                  className={`${INPUT_CLASS} ql-num`}
                  value={batchRef}
                  onChange={(e) => setBatchRef(e.target.value)}
                  required
                />
              </Field>
              <Field label={L('Settlement Date', 'নিষ্পত্তির তারিখ')}>
                <input
                  type="date"
                  className={`${INPUT_CLASS} ql-num`}
                  value={batchDate}
                  onChange={(e) => setBatchDate(e.target.value)}
                  required
                />
              </Field>
            </div>

            <Field
              label={L(
                `Batch HMAC-SHA256 Signature (Optional if per-transaction signature is included; verified via ${batchProvider}_WEBHOOK_SECRET)`,
                `ব্যাচ HMAC-SHA256 স্বাক্ষর (প্রতিটি লেনদেনে স্বাক্ষর থাকলে ঐচ্ছিক; ${batchProvider}_WEBHOOK_SECRET দিয়ে যাচাইকৃত)`,
              )}
            >
              <input
                type="text"
                className={`${INPUT_CLASS} ql-num text-xs`}
                value={batchSignature}
                onChange={(e) => setBatchSignature(e.target.value)}
                placeholder={L('sha256=<hex> or base64 HMAC signature for the batch payload', 'ব্যাচ পেলোডের sha256=<hex> বা base64 HMAC স্বাক্ষর')}
              />
            </Field>

            <Field
              label={L(
                'Transactions JSON Array (externalTrxId, amount, mdrFeeBps, invoiceId, signature)',
                'লেনদেন JSON অ্যারে (externalTrxId, amount, mdrFeeBps, invoiceId, signature)',
              )}
            >
              <textarea
                rows={8}
                className={`${INPUT_CLASS} ql-num text-xs`}
                value={batchTransactionsText}
                onChange={(e) => setBatchTransactionsText(e.target.value)}
                required
              />
            </Field>
          </form>
        )}
      </Dialog>
    </div>
  );
}
