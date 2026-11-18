import { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, CheckCircle2, FileText, Plus, WalletCards } from 'lucide-react';
import { localized } from '../../core/i18n';
import { DataTableContainer } from '../../components/ui/DataTable';
import { formatPoishaBdt, humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { usePreferences } from '../../preferences/AppPreferences';
import { purchaseApi, type OpenBill, type SupplierAdvance } from '../../purchases/api';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS } from '../setup/setupUi';
import type { PurchaseRefs } from './purchasesRefs';
import { TERRA_THEAD_ROW_CLASS, capsTrackingClass, formatDate, thLabelClass } from './purchasesUi';

export function SupplierAdvancesPanel({
  companyId,
  refs,
  canPost,
  onChanged,
}: {
  companyId: string;
  refs: PurchaseRefs;
  canPost: boolean;
  onChanged: () => void;
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [advances, setAdvances] = useState<SupplierAdvance[]>([]);
  const [openBills, setOpenBills] = useState<OpenBill[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [advanceDate, setAdvanceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [partyId, setPartyId] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [advanceAccountId, setAdvanceAccountId] = useState('');
  const [grossAmountBdt, setGrossAmountBdt] = useState('');
  const [tdsBdt, setTdsBdt] = useState('');
  const [reference, setReference] = useState('');
  const [narrationEn, setNarrationEn] = useState('');

  const [knockOffAdvance, setKnockOffAdvance] = useState<SupplierAdvance | null>(null);
  const [knockOffDocId, setKnockOffDocId] = useState('');
  const [knockOffDate, setKnockOffDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [knockOffAmountBdt, setKnockOffAmountBdt] = useState('');
  const [applying, setApplying] = useState(false);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const [advRes, billRes] = await Promise.all([
        purchaseApi.advances(companyId),
        purchaseApi.openBills(companyId),
      ]);
      setAdvances(advRes.advances);
      setOpenBills(billRes.bills);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateAdvance = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!partyId || !bankAccountId || !grossAmountBdt.trim() || !narrationEn.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await purchaseApi.createAdvance(
        companyId,
        {
          advanceDate,
          partyId,
          bankAccountId,
          advanceAccountId: advanceAccountId || null,
          grossAmountBdt: grossAmountBdt.trim(),
          tdsBdt: tdsBdt.trim() || null,
          reference: reference.trim() || null,
          narrationEn: narrationEn.trim(),
        },
        `SUPP-ADV-${companyId}-${partyId}-${advanceDate}-${grossAmountBdt.trim()}`,
      );
      setGrossAmountBdt('');
      setTdsBdt('');
      setReference('');
      setNarrationEn('');
      setShowCreate(false);
      await load();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const handleApplyKnockOff = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!knockOffAdvance || !knockOffDocId || !knockOffAmountBdt.trim()) return;
    setApplying(true);
    setError(null);
    try {
      await purchaseApi.applyAdvance(
        companyId,
        knockOffAdvance.id,
        {
          documentId: knockOffDocId,
          allocationDate: knockOffDate,
          amountBdt: knockOffAmountBdt.trim(),
        },
        `ADV-APPLY-${knockOffAdvance.id}-${knockOffDocId}-${knockOffAmountBdt.trim()}`,
      );
      setKnockOffAdvance(null);
      setKnockOffDocId('');
      setKnockOffAmountBdt('');
      await load();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setApplying(false);
    }
  };

  const supplierList = refs.suppliers.filter((s) => s.type === 'SUPPLIER' || s.type === 'BOTH');
  const assetAccounts = refs.accounts.filter((a) => a.accountType === 'ASSET');
  const matchingOpenBills = knockOffAdvance
    ? openBills.filter((b) => b.partyId === knockOffAdvance.partyId)
    : [];

  const totalUnappliedPoisha = advances
    .filter((a) => a.status === 'OPEN')
    .reduce((sum, a) => sum + BigInt(a.unappliedPoisha || '0'), 0n);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <article className="ql-apple-card p-4">
          <div className="flex items-center justify-between gap-2">
            <p className={`text-[12px] font-semibold text-ql-ink-muted ${capsTrackingClass(locale)}`}>{L('Open supplier advances', 'চলমান সরবরাহকারী অগ্রিম')}</p>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[7px] bg-ql-brand-soft text-ql-brand">
              <WalletCards size={15} strokeWidth={1.85} aria-hidden="true" />
            </span>
          </div>
          <p className="ql-num mt-2 text-[22px] font-semibold leading-none tracking-[-0.03em] text-ql-ink">
            {advances.filter((a) => a.status === 'OPEN').length}
          </p>
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {L('Available for bill knock-off', 'বিলের বিপরীতে সমন্বয়যোগ্য')}
          </p>
        </article>
        <article className="ql-apple-card p-4">
          <div className="flex items-center justify-between gap-2">
            <p className={`text-[12px] font-semibold text-ql-ink-muted ${capsTrackingClass(locale)}`}>{L('Unapplied advance asset (1140)', 'অসমন্বিত অগ্রিম ব্যালেন্স')}</p>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[7px] bg-ql-accent-soft text-ql-accent">
              <CheckCircle2 size={15} strokeWidth={1.85} aria-hidden="true" />
            </span>
          </div>
          <p className="ql-num mt-2 text-[22px] font-semibold leading-none tracking-[-0.03em] text-ql-brand">
            {formatPoishaBdt(totalUnappliedPoisha, locale)}
          </p>
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {L('Prepaid vendor balances awaiting invoice', 'সরবরাহকারী বিলের অপেক্ষায় অগ্রিম প্রদান')}
          </p>
        </article>
        <article className="ql-apple-card p-4">
          <div className="flex items-center justify-between gap-2">
            <p className={`text-[12px] font-semibold text-ql-ink-muted ${capsTrackingClass(locale)}`}>{L('Eligible open bills', 'বকেয়া সরবরাহকারী বিল')}</p>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[7px] bg-ql-sand text-ql-sand-ink">
              <FileText size={15} strokeWidth={1.85} aria-hidden="true" />
            </span>
          </div>
          <p className="ql-num mt-2 text-[22px] font-semibold leading-none tracking-[-0.03em] text-ql-ink">{openBills.length}</p>
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {L('Posted bills ready for advance settlement', 'অগ্রিম সমন্বয়ের জন্য প্রস্তুত পোস্টকৃত বিল')}
          </p>
        </article>
      </div>

      <section className="ql-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-bold tracking-[-0.025em] text-ql-ink">
              {L('Supplier advances & bill knock-off (Account 1140)', 'সরবরাহকারী অগ্রিম ও বিল সমন্বয় (হিসাব ১১৪০)')}
            </h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'Record advance payments to suppliers (with optional ITA 2023 TDS deduction at source) and knock off unapplied advance balances against posted purchase bills without double-paying cash.',
                'সরবরাহকারীদের অগ্রিম পরিশোধ (প্রযোজ্য ক্ষেত্রে উৎসে কর কর্তনসহ) লিপিবদ্ধ করুন এবং পরবর্তীতে পোস্টকৃত ক্রয় বিলের সাথে সরাসরি সমন্বয় করুন।',
              )}
            </p>
          </div>
          {canPost ? (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
            >
              <Plus size={15} /> {showCreate ? L('Hide form', 'ফর্ম লুকান') : L('Record supplier advance', 'নতুন অগ্রিম প্রদান')}
            </button>
          ) : null}
        </div>

        {error ? (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        ) : null}

        {showCreate && canPost ? (
          <form onSubmit={handleCreateAdvance} className="mt-5 rounded-xl border border-ql-border bg-ql-surface-muted/60 p-4 sm:p-5">
            <h3 className="text-[15px] font-bold text-ql-ink">
              {L('Disburse advance payment to supplier', 'সরবরাহকারীকে অগ্রিম প্রদান করুন')}
            </h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Advance date', 'অগ্রিমের তারিখ')} *
                <input
                  type="date"
                  required
                  value={advanceDate}
                  onChange={(e) => setAdvanceDate(e.target.value)}
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Supplier', 'সরবরাহকারী')} *
                <select
                  required
                  value={partyId}
                  onChange={(e) => setPartyId(e.target.value)}
                  className="ql-select mt-1 min-h-10 w-full text-[13px]"
                >
                  <option value="">{L('Select supplier…', 'সরবরাহকারী নির্বাচন করুন…')}</option>
                  {supplierList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} · {s.nameEn}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Bank / Cash / MFS account', 'ব্যাংক / নগদ হিসাব')} *
                <select
                  required
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  className="ql-select mt-1 min-h-10 w-full text-[13px]"
                >
                  <option value="">{L('Select disbursement account…', 'ব্যাংক হিসাব নির্বাচন করুন…')}</option>
                  {refs.bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.kind})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Gross advance amount (BDT)', 'মোট অগ্রিম পরিমাণ (টাকা)')} *
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={grossAmountBdt}
                  onChange={(e) => setGrossAmountBdt(e.target.value)}
                  placeholder="50000.00"
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('TDS deducted at source (BDT, optional)', 'উৎসে কর কর্তন (ঐচ্ছিক, টাকা)')}
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={tdsBdt}
                  onChange={(e) => setTdsBdt(e.target.value)}
                  placeholder="0.00"
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Advance GL asset account (default 1140)', 'অগ্রিম সম্পদ হিসাব (ডিফল্ট ১১৪০)')}
                <select
                  value={advanceAccountId}
                  onChange={(e) => setAdvanceAccountId(e.target.value)}
                  className="ql-select mt-1 min-h-10 w-full text-[13px]"
                >
                  <option value="">{L('Auto-select 1140 Advance to Suppliers', 'স্বয়ংক্রিয় (১১৪০ সরবরাহকারী অগ্রিম)')}</option>
                  {assetAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} · {a.nameEn}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Cheque / EFTN / MFS reference', 'চেক / রেফারেন্স নম্বর')}
                <input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="EFTN-2026-8841"
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted sm:col-span-2">
                {L('Narration / purpose of advance', 'অগ্রিম প্রদানের বিবরণ')} *
                <input
                  type="text"
                  required
                  value={narrationEn}
                  onChange={(e) => setNarrationEn(e.target.value)}
                  placeholder={L('30% mobilization advance against raw material PO', 'কাঁচামাল অর্ডারের বিপরীতে ৩০% অগ্রিম')}
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="ql-btn ql-btn-ghost min-h-10 text-[13px]"
              >
                {L('Cancel', 'বাতিল')}
              </button>
              <button type="submit" disabled={submitting} className="ql-btn ql-btn-primary min-h-10 text-[13px]">
                {submitting ? L('Posting…', 'পোস্ট হচ্ছে…') : L('Post advance & GL entry', 'অগ্রিম ও জার্নাল পোস্ট করুন')}
              </button>
            </div>
          </form>
        ) : null}

        {knockOffAdvance ? (
          <form onSubmit={handleApplyKnockOff} className="mt-5 rounded-xl border border-ql-brand/30 bg-ql-brand-soft/30 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-ql-ink">
                {L('Knock off advance', 'অগ্রিম সমন্বয় করুন')}: <span className="ql-num text-ql-brand">{knockOffAdvance.advanceNumber}</span> ({knockOffAdvance.partyNameEn})
              </h3>
              <span className="ql-badge ql-badge-brand ql-num">
                {L('Unapplied', 'অসমন্বিত')}: ৳ {knockOffAdvance.unappliedBdt}
              </span>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Select open supplier bill', 'বকেয়া বিল নির্বাচন করুন')} *
                <select
                  required
                  value={knockOffDocId}
                  onChange={(e) => {
                    const docId = e.target.value;
                    setKnockOffDocId(docId);
                    const bill = matchingOpenBills.find((b) => b.documentId === docId);
                    if (bill) {
                      const maxPoisha =
                        BigInt(bill.outstandingPoisha) < BigInt(knockOffAdvance.unappliedPoisha)
                          ? BigInt(bill.outstandingPoisha)
                          : BigInt(knockOffAdvance.unappliedPoisha);
                      setKnockOffAmountBdt((Number(maxPoisha) / 100).toFixed(2));
                    }
                  }}
                  className="ql-select mt-1 min-h-10 w-full text-[13px]"
                >
                  <option value="">{L('Choose posted bill…', 'পোস্টকৃত বিল নির্বাচন করুন…')}</option>
                  {matchingOpenBills.map((bill) => (
                    <option key={bill.documentId} value={bill.documentId}>
                      {bill.documentNo ?? bill.supplierInvoiceNo} · {L('Open', 'বকেয়া')}: ৳ {bill.outstandingBdt}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Knock-off date', 'সমন্বয়ের তারিখ')} *
                <input
                  type="date"
                  required
                  value={knockOffDate}
                  onChange={(e) => setKnockOffDate(e.target.value)}
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Knock-off amount (BDT)', 'সমন্বয়ের পরিমাণ (টাকা)')} *
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={knockOffAmountBdt}
                  onChange={(e) => setKnockOffAmountBdt(e.target.value)}
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setKnockOffAdvance(null)}
                className="ql-btn ql-btn-ghost min-h-10 text-[13px]"
              >
                {L('Cancel', 'বাতিল')}
              </button>
              <button type="submit" disabled={applying} className="ql-btn ql-btn-primary min-h-10 text-[13px]">
                <ArrowRightLeft size={14} />{' '}
                {applying ? L('Applying…', 'সমন্বয় হচ্ছে…') : L('Apply advance to bill (Dr AP / Cr 1140)', 'বিলে অগ্রিম সমন্বয় করুন')}
              </button>
            </div>
          </form>
        ) : null}

        <div className="mt-5">
          {loading && advances.length === 0 ? (
            <div className="space-y-3 py-6" aria-busy="true" aria-label={L('Loading supplier advances…', 'সরবরাহকারী অগ্রিম লোড হচ্ছে…')}>
              <div className="ql-skeleton h-10 w-full" />
              <div className="ql-skeleton h-10 w-full" />
              <div className="ql-skeleton h-10 w-3/4" />
            </div>
          ) : (
            <DataTableContainer>
              <table className="ql-table w-full min-w-[920px] text-[13px]">
                <caption className="sr-only">{L('Supplier advances ledger', 'সরবরাহকারী অগ্রিম খতিয়ান')}</caption>
                <thead>
                  <tr className={TERRA_THEAD_ROW_CLASS}>
                    <th scope="col" className={thLabelClass(locale)}>{L('Advance #', 'অগ্রিম নম্বর')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Date', 'তারিখ')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Supplier', 'সরবরাহকারী')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Bank / Ref', 'ব্যাংক / রেফারেন্স')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Gross Advance', 'মোট অগ্রিম')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('TDS Withheld', 'উৎসে কর')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Applied', 'সমন্বিত')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Unapplied', 'অসমন্বিত')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Status', 'স্ট্যাটাস')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Action', 'কার্যক্রম')}</th>
                  </tr>
                </thead>
                <tbody>
                  {advances.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-ql-ink-muted">
                        {L('No supplier advances recorded yet.', 'এখনো কোনো সরবরাহকারী অগ্রিম লিপিবদ্ধ হয়নি।')}
                      </td>
                    </tr>
                  ) : (
                    advances.map((adv) => (
                      <tr key={adv.id} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                        <td>
                          <div className="ql-num font-semibold text-ql-brand">{adv.advanceNumber}</div>
                          <div className="max-w-[200px] truncate text-[12px] text-ql-ink-muted">{adv.narrationEn}</div>
                        </td>
                        <td className="whitespace-nowrap text-ql-ink-muted">{formatDate(adv.advanceDate)}</td>
                        <td>
                          <div className="font-medium text-ql-ink">{adv.partyNameEn}</div>
                          <div className="ql-num text-[12px] text-ql-ink-muted">{adv.partyCode}</div>
                        </td>
                        <td>
                          <div className="font-medium text-ql-ink">{adv.bankAccountName}</div>
                          {adv.reference ? <div className="ql-num text-[12px] text-ql-ink-muted">{adv.reference}</div> : null}
                        </td>
                        <td className="ql-num text-right font-semibold">৳ {adv.grossAmountBdt}</td>
                        <td className="ql-num text-right text-ql-ink-muted">৳ {adv.tdsBdt}</td>
                        <td className="ql-num text-right text-ql-accent">৳ {adv.allocatedBdt}</td>
                        <td className="ql-num text-right font-bold text-ql-ink">৳ {adv.unappliedBdt}</td>
                        <td>
                          {adv.status === 'OPEN' ? (
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-warning/25 bg-ql-warning-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-warning">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-warning" aria-hidden="true" />
                              {L('Open', 'চলমান')}
                            </span>
                          ) : adv.status === 'FULLY_APPLIED' ? (
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-accent/25 bg-ql-accent-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-accent">
                              <CheckCircle2 size={12} aria-hidden="true" /> {L('Fully Applied', 'পূর্ণ সমন্বিত')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-border-strong/60 bg-ql-surface-muted px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-ink-muted">
                              {humanizeEnumLabel(adv.status, locale)}
                            </span>
                          )}
                        </td>
                        <td className="text-right">
                          {canPost && adv.status === 'OPEN' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setKnockOffAdvance(adv);
                                setKnockOffDocId('');
                                setKnockOffAmountBdt(adv.unappliedBdt);
                              }}
                              className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                            >
                              <ArrowRightLeft size={12} /> {L('Knock off bill', 'বিলে সমন্বয়')}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </DataTableContainer>
          )}
        </div>
      </section>
    </div>
  );
}

export { WalletCards };
