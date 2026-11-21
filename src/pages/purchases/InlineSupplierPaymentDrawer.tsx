import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Ban, CreditCard, Landmark } from 'lucide-react';
import { InlineSlideOverDrawer } from '../../components/ui/ConnectedDocumentHeader';
import { formatPoishaBdt, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import { bdtToPoisha } from '../../core/money';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type { PaymentPreview, PurchaseDocument, PurchasePayment, PurchasePaymentApproval } from '../../purchases/api';
import { purchaseApi } from '../../purchases/api';
import type { BankAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, SELECT_CLASS } from '../setup/setupUi';
import { newKey, todayIso } from './purchasesUi';

/** ITA 2023 s.55 — cash payments above ৳50,000 risk expense disallowance. */
const CASH_S55_LIMIT = 5_000_000n;
/** Hard ceiling — cash supplier payments above ৳100,000 are blocked (s.46 / VAT rebate cash rule). */
const CASH_S46_LIMIT = 10_000_000n;

function formatPoishaInput(poisha: bigint): string {
  const safe = poisha < 0n ? 0n : poisha;
  return `${safe / 100n}.${(safe % 100n).toString().padStart(2, '0')}`;
}

function safeBdtToPoisha(raw: string): bigint {
  try {
    const value = bdtToPoisha(raw.trim() || '0');
    return value < 0n ? 0n : value;
  } catch {
    return 0n;
  }
}

export interface InlineSupplierPaymentDrawerProps {
  open: boolean;
  onClose: () => void;
  companyId: string;
  document: PurchaseDocument;
  bankAccounts: BankAccount[];
  onRecorded: (result: { payment?: PurchasePayment; approvalRequest?: PurchasePaymentApproval }) => void;
}

export function InlineSupplierPaymentDrawer({
  open,
  onClose,
  companyId,
  document,
  bankAccounts,
  onRecorded,
}: InlineSupplierPaymentDrawerProps) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const activeBanks = useMemo(() => bankAccounts.filter((b) => b.status === 'ACTIVE'), [bankAccounts]);
  const defaultBankId =
    activeBanks.find((b) => b.isPrincipal && b.kind !== 'CASH')?.id ??
    activeBanks.find((b) => b.kind !== 'CASH')?.id ??
    activeBanks[0]?.id ??
    '';
  const openPoisha = toBigIntSafe(document.apOutstandingPoisha ?? document.grossPoisha);

  const [paymentDate, setPaymentDate] = useState(todayIso());
  const [bankAccountId, setBankAccountId] = useState(defaultBankId);
  const [allocationAmount, setAllocationAmount] = useState(formatPoishaInput(openPoisha));
  const [reference, setReference] = useState('');
  const [narrationEn, setNarrationEn] = useState('');
  const [preview, setPreview] = useState<PaymentPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPaymentDate(todayIso());
    setBankAccountId(defaultBankId);
    setAllocationAmount(formatPoishaInput(openPoisha));
    setReference('');
    setNarrationEn(`Payment against ${document.documentNo ?? document.supplierInvoiceNo}`);
    setPreview(null);
    setError(null);
    // Reset only when the drawer opens or the document changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, document.id]);

  const allocationPoisha = safeBdtToPoisha(allocationAmount);
  const allocationValid = allocationPoisha > 0n && allocationPoisha <= openPoisha;

  useEffect(() => {
    if (!open || !allocationValid) {
      setPreview(null);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPreviewing(true);
      purchaseApi
        .previewPayment(companyId, {
          paymentDate,
          partyId: document.partyId,
          allocations: [{ documentId: document.id, amount: allocationAmount }],
        })
        .then((response) => {
          if (!cancelled) {
            setPreview(response.preview);
            setError(null);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setPreview(null);
            setError(apiErrorMessage(err, locale));
          }
        })
        .finally(() => {
          if (!cancelled) setPreviewing(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, allocationValid, allocationAmount, paymentDate, companyId, document.id, document.partyId, locale]);

  const selectedBank = activeBanks.find((b) => b.id === bankAccountId);
  const isCashChannel = selectedBank?.kind === 'CASH';
  const cashPoisha = preview ? toBigIntSafe(preview.totalCashPoisha) : safeBdtToPoisha(allocationAmount);
  const isCashBlocked = isCashChannel && cashPoisha > CASH_S46_LIMIT;
  const isCashWarning = isCashChannel && !isCashBlocked && cashPoisha > CASH_S55_LIMIT;
  const firstNonCash = activeBanks.find((b) => b.kind !== 'CASH');
  const switchToBank = () => {
    if (firstNonCash) setBankAccountId(firstNonCash.id);
  };

  const canSubmit = Boolean(bankAccountId) && allocationValid && preview !== null && !isCashBlocked && !busy && !previewing;

  const submit = async () => {
    if (!bankAccountId) return setError(L('Select a bank or cash account.', 'একটি ব্যাংক বা নগদ হিসাব নির্বাচন করুন।'));
    if (!allocationValid) return setError(L('Allocation must be above zero and within the open balance.', 'বরাদ্দ শূন্যের বেশি ও বকেয়ার মধ্যে হতে হবে।'));
    if (!preview) return setError(L('Wait for the withholding preview to load.', 'উৎসে কর প্রিভিউ লোড হওয়া পর্যন্ত অপেক্ষা করুন।'));
    if (isCashBlocked) return;
    setBusy(true);
    setError(null);
    try {
      const result = await purchaseApi.postPayment(
        companyId,
        {
          paymentDate,
          partyId: document.partyId,
          branchId: document.branchId,
          bankAccountId,
          amount: preview.totalCashBdt,
          reference: reference.trim() || null,
          narrationEn: narrationEn.trim() || null,
          allocations: [{ documentId: document.id, amount: formatPoishaInput(allocationPoisha) }],
        },
        newKey('inline-supplier-payment'),
      );
      onRecorded({ payment: result.payment, approvalRequest: result.approvalRequest });
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, locale));
    } finally {
      setBusy(false);
    }
  };

  const rows: Array<{ label: string; value: string | null; strong?: boolean }> = [
    { label: L('Gross allocation', 'মোট বরাদ্দ'), value: preview?.totalAllocationPoisha ?? null },
    { label: L('VDS withheld', 'ভিডিএস কর্তন'), value: preview?.totalVdsPoisha ?? null },
    { label: L('TDS withheld', 'টিডিএস কর্তন'), value: preview?.totalTdsPoisha ?? null },
    { label: L('Net cash to supplier', 'সরবরাহকারীকে নিট পরিশোধ'), value: preview?.totalCashPoisha ?? null, strong: true },
  ];

  return (
    <InlineSlideOverDrawer
      open={open}
      onClose={onClose}
      title={L('Pay supplier bill', 'সরবরাহকারী বিল পরিশোধ')}
      subtitle={`${document.partyNameEn} · ${document.documentNo ?? document.supplierInvoiceNo} · ${L('Open', 'বকেয়া')} ${formatPoishaBdt(openPoisha, locale)}`}
      footer={
        <>
          <button type="button" className="ql-btn ql-btn-secondary" onClick={onClose} disabled={busy}>
            {L('Cancel', 'বাতিল')}
          </button>
          <button type="button" className="ql-btn ql-btn-primary" onClick={() => void submit()} disabled={!canSubmit}>
            <CreditCard size={15} aria-hidden="true" />
            <span>{busy ? L('Recording…', 'রেকর্ড হচ্ছে…') : L('Record payment', 'পরিশোধ রেকর্ড করুন')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorBanner message={error} locale={locale} /> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={L('Payment date', 'পরিশোধের তারিখ')} required>
            <input type="date" className={INPUT_CLASS} value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
          </Field>
          <Field label={L('Pay from', 'যে হিসাব থেকে')} required>
            <select className={SELECT_CLASS} value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}>
              <option value="">{L('Select account', 'হিসাব নির্বাচন')}</option>
              {activeBanks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.kind}){b.isPrincipal ? ' ★' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label={L('Allocate to this bill (৳)', 'এই বিলে বরাদ্দ (৳)')} required hint={`${L('Max', 'সর্বোচ্চ')} ${formatPoishaBdt(openPoisha, locale)}`}>
            <input inputMode="decimal" className={`${INPUT_CLASS} ql-num`} value={allocationAmount} onChange={(e) => setAllocationAmount(e.target.value)} />
          </Field>
          <Field label={L('Reference / cheque no.', 'রেফারেন্স / চেক নং')}>
            <input className={INPUT_CLASS} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
        </div>
        <Field label={L('Narration', 'বিবরণ')}>
          <input className={INPUT_CLASS} value={narrationEn} onChange={(e) => setNarrationEn(e.target.value)} />
        </Field>

        {isCashBlocked ? (
          <div role="alert" className="flex flex-wrap items-start justify-between gap-2 rounded-ql-control border border-ql-danger/35 bg-ql-danger-soft px-3.5 py-2.5 text-[13px] text-ql-danger">
            <p className="flex min-w-0 flex-1 items-start gap-2 font-semibold">
              <Ban size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{L('Cash payments above ৳1,00,000 to a supplier are blocked. Pay through a bank / MFS channel.', '৳১,০০,০০০-এর বেশি নগদ সরবরাহকারী পরিশোধ বন্ধ। ব্যাংক / এমএফএস ব্যবহার করুন।')}</span>
            </p>
            {firstNonCash ? (
              <button type="button" className="ql-btn ql-btn-danger" onClick={switchToBank}>
                <Landmark size={14} aria-hidden="true" />
                <span>{L('Switch to Bank', 'ব্যাংকে পরিবর্তন')}</span>
              </button>
            ) : null}
          </div>
        ) : isCashWarning ? (
          <div role="status" className="flex flex-wrap items-start justify-between gap-2 rounded-ql-control border border-ql-warning/35 bg-ql-warning-soft px-3.5 py-2.5 text-[13px] text-ql-ink">
            <p className="flex min-w-0 flex-1 items-start gap-2">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-ql-warning" aria-hidden="true" />
              <span>{L('ITA 2023 s.55: cash payments above ৳50,000 risk expense disallowance. Prefer a bank transfer.', 'আয়কর আইন ২০২৩ ধারা ৫৫: ৳৫০,০০০-এর বেশি নগদ পরিশোধে খরচ অননুমোদনের ঝুঁকি। ব্যাংক ট্রান্সফার ব্যবহার করুন।')}</span>
            </p>
            {firstNonCash ? (
              <button type="button" className="ql-btn ql-btn-secondary" onClick={switchToBank}>
                <Landmark size={14} aria-hidden="true" />
                <span>{L('Switch to Bank', 'ব্যাংকে পরিবর্তন')}</span>
              </button>
            ) : null}
          </div>
        ) : null}

        <section className="ql-card rounded-ql-card p-4" aria-live="polite">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-[13.5px] font-semibold text-ql-ink">{L('Server withholding preview', 'সার্ভার উৎসে কর প্রিভিউ')}</h3>
            {previewing ? <span className="ql-badge ql-badge-neutral text-[12px]">{L('Calculating…', 'হিসাব হচ্ছে…')}</span> : null}
          </div>
          <dl className="divide-y divide-ql-border">
            {rows.map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
                <dt className={row.strong ? 'font-semibold text-ql-ink' : 'text-ql-ink-muted'}>{row.label}</dt>
                <dd className={`ql-num ${row.strong ? 'text-[15px] font-bold text-ql-brand' : 'text-ql-ink'}`}>
                  {row.value !== null ? formatPoishaBdt(row.value, locale) : '—'}
                </dd>
              </div>
            ))}
          </dl>
          {!allocationValid ? (
            <p className="mt-2 text-[12px] text-ql-danger">{L('Enter an allocation above zero and within the open balance.', 'শূন্যের বেশি ও বকেয়ার মধ্যে বরাদ্দ লিখুন।')}</p>
          ) : null}
        </section>
      </div>
    </InlineSlideOverDrawer>
  );
}
