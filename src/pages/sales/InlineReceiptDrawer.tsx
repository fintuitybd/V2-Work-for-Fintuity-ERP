import { useCallback, useEffect, useRef, useState } from 'react';
import { SlideOverDrawer } from '../../components/precision';
import { formatPoishaBdt, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import { bdtToPoisha } from '../../core/money';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { salesApi, type SalesDocument, type SalesReceipt } from '../../sales/api';
import type { BankAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';
import { SALES_INPUT, SALES_SELECT, newIdempotencyKey, todayIso } from './salesUi';

export interface InlineReceiptDrawerProps {
  open: boolean;
  onClose: () => void;
  companyId: string;
  document: SalesDocument;
  bankAccounts: BankAccount[];
  onRecorded: (receipt: SalesReceipt) => void;
}

function formatPoishaInput(poisha: bigint): string {
  const safe = poisha < 0n ? 0n : poisha;
  return `${safe / 100n}.${(safe % 100n).toString().padStart(2, '0')}`;
}

function safeBdtToPoisha(raw: string): bigint {
  if (!raw.trim()) return 0n;
  try {
    const value = bdtToPoisha(raw);
    return value < 0n ? 0n : value;
  } catch {
    return 0n;
  }
}

const LABEL = 'mb-1 block text-[12.5px] font-semibold text-ql-ink-muted';

type PendingReceipt = { payload: string; key: string };

export async function postInlineSalesReceipt(
  request: { current: PendingReceipt | null },
  companyId: string,
  input: Parameters<typeof salesApi.postReceipt>[1],
) {
  const payload = JSON.stringify(input);
  if (request.current?.payload !== payload)
    request.current = { payload, key: newIdempotencyKey('inline-sales-receipt') };
  const response = await salesApi.postReceipt(companyId, input, request.current.key);
  request.current = null;
  return response.receipt;
}

export function InlineReceiptDrawer({
  open,
  onClose,
  companyId,
  document,
  bankAccounts,
  onRecorded,
}: InlineReceiptDrawerProps) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const activeBanks = bankAccounts.filter((b) => b.status === 'ACTIVE');
  const defaultBankId = activeBanks.find((b) => b.isPrincipal)?.id ?? activeBanks[0]?.id ?? '';
  const openPoisha = toBigIntSafe(document.arOutstandingPoisha);

  const [bankAccountId, setBankAccountId] = useState(defaultBankId);
  const [receiptDate, setReceiptDate] = useState(todayIso());
  const [amount, setAmount] = useState(formatPoishaInput(openPoisha));
  const [tdsDeducted, setTdsDeducted] = useState('0.00');
  const [vdsDeducted, setVdsDeducted] = useState('0.00');
  const [aitCertificateNo, setAitCertificateNo] = useState('');
  const [aitCertificateDate, setAitCertificateDate] = useState('');
  const [reference, setReference] = useState('');
  const [narrationEn, setNarrationEn] = useState(`Receipt against ${document.documentNo ?? 'Sales Invoice'}`);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestKey = useRef<PendingReceipt | null>(null);
  const submitting = useRef(false);

  useEffect(() => {
    if (!open) return;
    setBankAccountId(defaultBankId);
    setReceiptDate(todayIso());
    setAmount(formatPoishaInput(openPoisha));
    setTdsDeducted('0.00');
    setVdsDeducted('0.00');
    setAitCertificateNo('');
    setAitCertificateDate('');
    setReference('');
    setNarrationEn(`Receipt against ${document.documentNo ?? 'Sales Invoice'}`);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, document.id]);

  const cashPoisha = safeBdtToPoisha(amount);
  const tdsPoisha = safeBdtToPoisha(tdsDeducted);
  const vdsPoisha = safeBdtToPoisha(vdsDeducted);
  const totalSettledPoisha = cashPoisha + tdsPoisha + vdsPoisha;
  const remainingPoisha = openPoisha > totalSettledPoisha ? openPoisha - totalSettledPoisha : 0n;

  const matchCash = () =>
    setAmount(formatPoishaInput(openPoisha > tdsPoisha + vdsPoisha ? openPoisha - tdsPoisha - vdsPoisha : 0n));

  const submit = async () => {
    if (submitting.current) return;
    if (!bankAccountId) {
      setError(L('Select a bank or cash account.', 'একটি ব্যাংক বা নগদ অ্যাকাউন্ট নির্বাচন করুন।'));
      return;
    }
    if (totalSettledPoisha <= 0n) {
      setError(
        L('Enter a cash, TDS or VDS amount greater than zero.', 'নগদ, টিডিএস বা ভিডিএস পরিমাণ শূন্যের বেশি দিন।'),
      );
      return;
    }
    if (totalSettledPoisha > openPoisha) {
      setError(
        L(
          `Total settled (${formatPoishaBdt(totalSettledPoisha, locale)}) exceeds the outstanding balance (${formatPoishaBdt(openPoisha, locale)}).`,
          `মোট নিষ্পত্তি (${formatPoishaBdt(totalSettledPoisha, locale)}) বকেয়ার (${formatPoishaBdt(openPoisha, locale)}) বেশি।`,
        ),
      );
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const input = {
        receiptDate,
        partyId: document.partyId,
        branchId: document.branchId,
        bankAccountId,
        amount: formatPoishaInput(cashPoisha),
        tdsDeducted: formatPoishaInput(tdsPoisha),
        vdsDeducted: formatPoishaInput(vdsPoisha),
        aitCertificateNo: aitCertificateNo.trim() || null,
        aitCertificateDate: aitCertificateDate.trim() || null,
        reference: reference.trim() || null,
        narrationEn: narrationEn.trim() || null,
        allocations: [{ documentId: document.id, amount: formatPoishaInput(totalSettledPoisha) }],
      };
      const receipt = await postInlineSalesReceipt(requestKey, companyId, input);
      onRecorded(receipt);
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const summaryRows: Array<[string, bigint, boolean]> = [
    [L('Outstanding', 'বকেয়া'), openPoisha, false],
    [L('Cash received', 'নগদ প্রাপ্তি'), cashPoisha, false],
    [L('TDS withheld', 'কর্তিত টিডিএস'), tdsPoisha, false],
    [L('VDS withheld', 'কর্তিত ভিডিএস'), vdsPoisha, false],
    [L('Remaining after receipt', 'প্রাপ্তির পর অবশিষ্ট'), remainingPoisha, true],
  ];

  return (
    <SlideOverDrawer
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      closeLabel={L('Close receipt form', 'প্রাপ্তি ফর্ম বন্ধ করুন')}
      title={L('Record Receipt', 'প্রাপ্তি রেকর্ড করুন')}
      description={`${document.partyNameEn} · ${document.documentNo ?? L('Draft', 'খসড়া')}`}
      footer={
        <>
          <button type="button" className="ql-btn ql-btn-secondary" onClick={onClose} disabled={busy}>
            {L('Cancel', 'বাতিল')}
          </button>
          <button type="button" className="ql-btn ql-btn-primary" onClick={() => void submit()} disabled={busy}>
            {busy ? L('Posting…', 'পোস্ট হচ্ছে…') : L('Post Receipt', 'প্রাপ্তি পোস্ট করুন')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorBanner message={error} /> : null}
        <div className="ql-card rounded-ql-card bg-ql-surface-muted/50 p-3.5">
          <dl className="space-y-1.5 text-[13px]">
            {summaryRows.map(([label, value, strong]) => (
              <div key={label} className="flex items-center justify-between gap-3">
                <dt className={strong ? 'font-semibold text-ql-ink' : 'text-ql-ink-muted'}>{label}</dt>
                <dd className={`ql-num ${strong ? 'font-bold text-ql-brand' : 'text-ql-ink'}`}>
                  {formatPoishaBdt(value, locale)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={LABEL} htmlFor="ird-bank">
              {L('Deposit to', 'জমা হবে')}
            </label>
            <select
              id="ird-bank"
              className={SALES_SELECT}
              value={bankAccountId}
              onChange={(e) => setBankAccountId(e.target.value)}
            >
              <option value="">{L('Select account…', 'অ্যাকাউন্ট নির্বাচন…')}</option>
              {activeBanks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.maskedNumber ? ` · ${b.maskedNumber}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL} htmlFor="ird-date">
              {L('Receipt date', 'প্রাপ্তির তারিখ')}
            </label>
            <input
              id="ird-date"
              type="date"
              className={SALES_INPUT}
              value={receiptDate}
              onChange={(e) => setReceiptDate(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL} htmlFor="ird-amount">
              {L('Cash received (BDT)', 'নগদ প্রাপ্তি (৳)')}
            </label>
            <input
              id="ird-amount"
              inputMode="decimal"
              className={`${SALES_INPUT} ql-num text-right`}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL} htmlFor="ird-tds">
              {L('TDS deducted by buyer', 'ক্রেতা কর্তৃক টিডিএস')}
            </label>
            <input
              id="ird-tds"
              inputMode="decimal"
              className={`${SALES_INPUT} ql-num text-right`}
              value={tdsDeducted}
              onChange={(e) => setTdsDeducted(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL} htmlFor="ird-vds">
              {L('VDS deducted by buyer', 'ক্রেতা কর্তৃক ভিডিএস')}
            </label>
            <input
              id="ird-vds"
              inputMode="decimal"
              className={`${SALES_INPUT} ql-num text-right`}
              value={vdsDeducted}
              onChange={(e) => setVdsDeducted(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <button type="button" className="ql-btn ql-btn-secondary" onClick={matchCash}>
              {L('Match cash to open − tax', 'নগদ = বকেয়া − কর')}
            </button>
          </div>
          <div>
            <label className={LABEL} htmlFor="ird-ait">
              {L('AIT certificate no.', 'এআইটি সনদ নং')}
            </label>
            <input
              id="ird-ait"
              className={SALES_INPUT}
              value={aitCertificateNo}
              onChange={(e) => setAitCertificateNo(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL} htmlFor="ird-ait-date">
              {L('AIT certificate date', 'এআইটি সনদের তারিখ')}
            </label>
            <input
              id="ird-ait-date"
              type="date"
              className={SALES_INPUT}
              value={aitCertificateDate}
              onChange={(e) => setAitCertificateDate(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={LABEL} htmlFor="ird-ref">
              {L('Reference / cheque / TrxID', 'রেফারেন্স / চেক / ট্রানজ্যাকশন আইডি')}
            </label>
            <input
              id="ird-ref"
              className={SALES_INPUT}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={LABEL} htmlFor="ird-narr">
              {L('Narration', 'বিবরণ')}
            </label>
            <input
              id="ird-narr"
              className={SALES_INPUT}
              value={narrationEn}
              onChange={(e) => setNarrationEn(e.target.value)}
            />
          </div>
        </div>
      </div>
    </SlideOverDrawer>
  );
}
