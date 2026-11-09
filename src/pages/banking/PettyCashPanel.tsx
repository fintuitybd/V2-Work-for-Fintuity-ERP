import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Banknote, Loader2, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { bankingApi, type PettyCashFund, type PettyCashVoucher } from '../../banking/api';
import type { BankAccount, SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';
import { formatDate } from './bankingUi';

export function PettyCashPanel({
  companyId,
  banks,
  accounts,
  selectedBankId,
  canPost,
  refreshKey,
  onChanged,
}: {
  companyId: string;
  banks: BankAccount[];
  accounts: SetupAccount[];
  selectedBankId: string;
  canPost: boolean;
  refreshKey: number;
  onChanged: () => void;
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [funds, setFunds] = useState<PettyCashFund[]>([]);
  const [vouchers, setVouchers] = useState<PettyCashVoucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const today = new Date().toISOString().slice(0, 10);

  // Create Fund state
  const [fundName, setFundName] = useState('');
  const [glAccountId, setGlAccountId] = useState('');
  const [imprestLimit, setImprestLimit] = useState('50000.00');
  const [maxVoucherLimit, setMaxVoucherLimit] = useState('50000.00');
  const [fundingBankAccountId, setFundingBankAccountId] = useState(selectedBankId);
  const [fundingDate, setFundingDate] = useState(today);

  // Post Voucher state
  const [selectedFundId, setSelectedFundId] = useState('');
  const [voucherDate, setVoucherDate] = useState(today);
  const [expenseAccountId, setExpenseAccountId] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [descriptionEn, setDescriptionEn] = useState('');
  const [voucherAmount, setVoucherAmount] = useState('');

  const assetAccounts = accounts.filter((a) => a.isActive && a.accountType === 'ASSET');
  const expenseAccounts = accounts.filter((a) => a.isActive && a.accountType === 'EXPENSE');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await bankingApi.pettyCash(companyId);
      setFunds(res.funds);
      setVouchers(res.vouchers);
      if (res.funds[0] && !selectedFundId) {
        setSelectedFundId(res.funds[0].id);
      }
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, selectedFundId]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  const handleCreateFund = async (event: FormEvent) => {
    event.preventDefault();
    if (!canPost) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await bankingApi.createPettyCashFund(companyId, {
        nameEn: fundName,
        glAccountId,
        imprestLimit,
        maxVoucherLimit,
        fundingBankAccountId: fundingBankAccountId || null,
        fundingDate: fundingBankAccountId ? fundingDate : null,
      });
      setNotice(
        L(
          `Imprest Petty Cash Fund "${res.fund.nameEn}" created with float ${res.fund.currentBalanceBdt} BDT.`,
          `ইমপ্রেস্ট পেটি ক্যাশ তহবিল "${res.fund.nameEn}" ${res.fund.currentBalanceBdt} টাকা ফ্লোটসহ তৈরি হয়েছে।`,
        ),
      );
      setFundName('');
      setSelectedFundId(res.fund.id);
      await loadData();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const handlePostVoucher = async (event: FormEvent) => {
    event.preventDefault();
    if (!canPost || !selectedFundId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await bankingApi.postPettyCashVoucher(companyId, selectedFundId, {
        voucherDate,
        expenseAccountId,
        payeeName,
        descriptionEn,
        amount: voucherAmount,
      });
      setNotice(
        L(
          `Petty cash voucher ${res.voucher.voucherNo} (${res.voucher.amountBdt} BDT) posted to GL. Remaining float: ${res.fund.currentBalanceBdt} BDT.`,
          `পেটি ক্যাশ ভাউচার ${res.voucher.voucherNo} (${res.voucher.amountBdt} টাকা) জিএল-এ পোস্ট হয়েছে। অবশিষ্ট ফ্লোট: ${res.fund.currentBalanceBdt} টাকা।`,
        ),
      );
      setPayeeName('');
      setDescriptionEn('');
      setVoucherAmount('');
      await loadData();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const handleReplenish = async (fund: PettyCashFund) => {
    if (!canPost || !selectedBankId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await bankingApi.replenishPettyCashFund(companyId, fund.id, {
        bankAccountId: selectedBankId,
        replenishmentDate: today,
      });
      setNotice(
        L(
          `Replenished "${res.fund.nameEn}" back to its imprest limit (${res.fund.currentBalanceBdt} BDT).`,
          `"${res.fund.nameEn}" পুনরায় এর ইমপ্রেস্ট সীমায় (${res.fund.currentBalanceBdt} টাকা) পূরণ করা হয়েছে।`,
        ),
      );
      await loadData();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {canPost ? (
          <form onSubmit={handleCreateFund} className="ql-card p-5 space-y-4">
            <div>
              <p className="ql-kicker">{L('Imprest Float Setup', 'ইমপ্রেস্ট ফ্লোট সেটআপ')}</p>
              <h3 className="mt-1 text-[17px] font-semibold text-ink-900">
                {L('Establish Petty Cash Imprest Fund', 'পেটি ক্যাশ ইমপ্রেস্ট তহবিল স্থাপন করুন')}
              </h3>
              <p className="mt-1 text-[12px] text-ink-500">
                {L(
                  'Enforces Income Tax Act 2023 s.30(m) single-voucher cash expenditure cap (default 50,000 BDT, statutory max 100,000 BDT).',
                  'আয়কর আইন ২০২৩ ধারা ৩০(এম) অনুযায়ী একক ভাউচার নগদ ব্যয়ের সীমা কার্যকর করে।',
                )}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={L('Fund Name', 'তহবিলের নাম')} required>
                <input
                  value={fundName}
                  onChange={(e) => setFundName(e.target.value)}
                  className={INPUT_CLASS}
                  placeholder="e.g. Dhaka HQ Office Float"
                  required
                  disabled={busy}
                />
              </Field>
              <Field label={L('Petty Cash Asset GL Account', 'পেটি ক্যাশ অ্যাসেট জিএল হিসাব')} required>
                <select
                  value={glAccountId}
                  onChange={(e) => setGlAccountId(e.target.value)}
                  className={INPUT_CLASS}
                  required
                  disabled={busy}
                >
                  <option value="">{L('Select asset GL…', 'অ্যাসেট জিএল নির্বাচন…')}</option>
                  {assetAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.nameEn}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={L('Imprest Float Limit (BDT)', 'ইমপ্রেস্ট ফ্লোট সীমা (টাকা)')} required>
                <input
                  inputMode="decimal"
                  value={imprestLimit}
                  onChange={(e) => setImprestLimit(e.target.value)}
                  className={INPUT_CLASS}
                  required
                  disabled={busy}
                />
              </Field>
              <Field label={L('Max Single Voucher Cap (BDT)', 'সর্বোচ্চ একক ভাউচার সীমা (টাকা)')} required>
                <input
                  inputMode="decimal"
                  value={maxVoucherLimit}
                  onChange={(e) => setMaxVoucherLimit(e.target.value)}
                  className={INPUT_CLASS}
                  required
                  disabled={busy}
                />
              </Field>
              <Field label={L('Initial Funding Bank (optional)', 'প্রাথমিক অর্থায়ন ব্যাংক (ঐচ্ছিক)')}>
                <select
                  value={fundingBankAccountId}
                  onChange={(e) => setFundingBankAccountId(e.target.value)}
                  className={INPUT_CLASS}
                  disabled={busy}
                >
                  <option value="">{L('Fund later via replenishment', 'পরে রিপ্লেনিশমেন্টের মাধ্যমে অর্থায়ন')}</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.glAccountCode})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={L('Funding Date', 'অর্থায়নের তারিখ')}>
                <input
                  type="date"
                  value={fundingDate}
                  onChange={(e) => setFundingDate(e.target.value)}
                  className={INPUT_CLASS}
                  disabled={busy || !fundingBankAccountId}
                />
              </Field>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={busy} className="ql-btn ql-btn-primary min-h-10 text-[13px]">
                <Plus size={15} /> {L('Create Imprest Fund', 'ইমপ্রেস্ট তহবিল তৈরি করুন')}
              </button>
            </div>
          </form>
        ) : null}

        {canPost && funds.length > 0 ? (
          <form onSubmit={handlePostVoucher} className="ql-card p-5 space-y-4">
            <div>
              <p className="ql-kicker">{L('Disbursement Voucher', 'ব্যয় ভাউচার')}</p>
              <h3 className="mt-1 text-[17px] font-semibold text-ink-900">
                {L('Post Petty Cash Expense Voucher', 'পেটি ক্যাশ ব্যয় ভাউচার পোস্ট করুন')}
              </h3>
              <p className="mt-1 text-[12px] text-ink-500">
                {L(
                  'Posts DR Expense / CR Petty Cash GL immediately and deducts from the active imprest float.',
                  'তাৎক্ষণিকভাবে ডেবিট ব্যয় / ক্রেডিট পেটি ক্যাশ জিএল পোস্ট করে এবং সক্রিয় ফ্লোট থেকে বিয়োগ করে।',
                )}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={L('Petty Cash Fund', 'পেটি ক্যাশ তহবিল')} required>
                <select
                  value={selectedFundId}
                  onChange={(e) => setSelectedFundId(e.target.value)}
                  className={INPUT_CLASS}
                  required
                  disabled={busy}
                >
                  {funds.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nameEn} (Avail: {f.currentBalanceBdt} BDT)
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={L('Voucher Date', 'ভাউচার তারিখ')} required>
                <input
                  type="date"
                  value={voucherDate}
                  onChange={(e) => setVoucherDate(e.target.value)}
                  className={INPUT_CLASS}
                  required
                  disabled={busy}
                />
              </Field>
              <Field label={L('Expense GL Account', 'ব্যয় জিএল হিসাব')} required>
                <select
                  value={expenseAccountId}
                  onChange={(e) => setExpenseAccountId(e.target.value)}
                  className={INPUT_CLASS}
                  required
                  disabled={busy}
                >
                  <option value="">{L('Select expense GL…', 'ব্যয় জিএল নির্বাচন…')}</option>
                  {expenseAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.nameEn}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={L('Amount (BDT)', 'পরিমাণ (টাকা)')} required>
                <input
                  inputMode="decimal"
                  value={voucherAmount}
                  onChange={(e) => setVoucherAmount(e.target.value)}
                  className={INPUT_CLASS}
                  placeholder="0.00"
                  required
                  disabled={busy}
                />
              </Field>
              <Field label={L('Payee Name', 'প্রাপকের নাম')} required>
                <input
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  className={INPUT_CLASS}
                  placeholder="e.g. Office Courier / Tea Vendor"
                  required
                  disabled={busy}
                />
              </Field>
              <Field label={L('Expense Description', 'ব্যয়ের বিবরণ')} required>
                <input
                  value={descriptionEn}
                  onChange={(e) => setDescriptionEn(e.target.value)}
                  className={INPUT_CLASS}
                  placeholder="e.g. Dispatch of statutory VAT return"
                  required
                  disabled={busy}
                />
              </Field>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={busy} className="ql-btn ql-btn-primary min-h-10 text-[13px]">
                <Banknote size={15} /> {L('Post Petty Cash Voucher', 'পেটি ক্যাশ ভাউচার পোস্ট করুন')}
              </button>
            </div>
          </form>
        ) : null}
      </div>

      <section className="ql-card overflow-hidden">
        <div className="ql-card-header">
          <div>
            <p className="ql-kicker">{L('Imprest Floats', 'ইমপ্রেস্ট ফ্লোটসমূহ')}</p>
            <h3 className="mt-1 text-[18px] font-semibold text-ink-900">
              {L('Active Petty Cash Funds & Top-Up Replenishment', 'সক্রিয় পেটি ক্যাশ তহবিল ও টপ-আপ রিপ্লেনিশমেন্ট')}
            </h3>
          </div>
          <span className="ql-badge ql-badge-success">
            <ShieldCheck size={13} /> {L('ITA s.30(m) Cap Enforced', 'ধারা ৩০(এম) সীমা কার্যকর')}
          </span>
        </div>
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-[13px] text-ink-500">
            <Loader2 size={16} className="animate-spin" /> {L('Loading petty cash funds…', 'পেটি ক্যাশ তহবিল লোড হচ্ছে…')}
          </div>
        ) : funds.length === 0 ? (
          <div className="p-6 text-[13px] text-ink-500">
            {L('No imprest petty cash funds created yet.', 'এখনও কোনো ইমপ্রেস্ট পেটি ক্যাশ তহবিল তৈরি হয়নি।')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-[12px]">
              <thead className="bg-surface-2/60 text-ink-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">{L('Fund Name', 'তহবিলের নাম')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Custodian', 'তত্ত্বাবধায়ক')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('GL Account', 'জিএল হিসাব')}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{L('Imprest Limit', 'ইমপ্রেস্ট সীমা')}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{L('Voucher Cap', 'ভাউচার সীমা')}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{L('Current Float', 'বর্তমান ফ্লোট')}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{L('Deficit / Top-up', 'ঘাটতি / টপ-আপ')}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{L('Action', 'পদক্ষেপ')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {funds.map((fund) => (
                  <tr key={fund.id}>
                    <td className="px-3 py-2.5 font-semibold text-ink-900">{fund.nameEn}</td>
                    <td className="px-3 py-2.5">{fund.custodianName}</td>
                    <td className="px-3 py-2.5 font-mono">{fund.glAccountCode} · {fund.glAccountName}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fund.imprestLimitBdt}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{fund.maxVoucherBdt}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                      {fund.currentBalanceBdt}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700">
                      {fund.replenishmentNeededBdt}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {canPost && BigInt(fund.replenishmentNeededPoisha) > 0n ? (
                        <button
                          type="button"
                          onClick={() => void handleReplenish(fund)}
                          disabled={busy}
                          className="ql-btn ql-btn-secondary min-h-8 px-2.5 text-[11px]"
                        >
                          <RefreshCw size={12} /> {L('Replenish Float', 'ফ্লোট পূরণ করুন')}
                        </button>
                      ) : (
                        <span className="text-[11px] text-ink-400">{L('Full float', 'পূর্ণ ফ্লোট')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {vouchers.length > 0 ? (
        <section className="ql-card overflow-hidden">
          <div className="ql-card-header">
            <div>
              <p className="ql-kicker">{L('Voucher Register', 'ভাউচার রেজিস্টার')}</p>
              <h3 className="mt-1 text-[17px] font-semibold text-ink-900">
                {L('Posted Petty Cash Vouchers', 'পোস্টকৃত পেটি ক্যাশ ভাউচারসমূহ')}
              </h3>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[12px]">
              <thead className="bg-surface-2/60 text-ink-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">{L('Voucher #', 'ভাউচার #')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Date', 'তারিখ')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Fund', 'তহবিল')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Payee & Description', 'প্রাপক ও বিবরণ')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Expense GL', 'ব্যয় জিএল')}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{L('Amount (BDT)', 'পরিমাণ (টাকা)')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Journal', 'জার্নাল')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {vouchers.map((v) => (
                  <tr key={v.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold text-ink-900">{v.voucherNo}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatDate(v.voucherDate)}</td>
                    <td className="px-3 py-2.5">{v.fundName}</td>
                    <td className="px-3 py-2.5">
                      <span className="font-medium text-ink-900">{v.payeeName}</span> — {v.descriptionEn}
                    </td>
                    <td className="px-3 py-2.5 font-mono">{v.expenseAccountCode} · {v.expenseAccountName}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-ink-900">
                      {v.amountBdt}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-ink-500">{v.journalNumber ?? v.journalId.slice(0, 8)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
export default PettyCashPanel;
