import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Banknote, Coins, Plus, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { bankingApi, type PettyCashFund, type PettyCashVoucher } from '../../banking/api';
import type { BankAccount, SetupAccount } from '../../setup/api';
import { DataTableContainer } from '../../components/ui/DataTable';
import { AccountCombobox } from '../../components/ui/AccountCombobox';
import { SheetAutoChip, SpreadsheetGrid } from '../../components/ui/SpreadsheetGrid';
import { normalizeNumericPaste, suggestCodingFromDescription } from '../../core/automation/entryAutomation';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { formatDate, StatCard } from './bankingUi';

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
  const { locale, money } = usePreferences();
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

  const summary = useMemo(() => {
    let totalImprestPoisha = 0n;
    let totalFloatPoisha = 0n;
    let totalDeficitPoisha = 0n;
    for (const f of funds) {
      totalImprestPoisha += BigInt(f.imprestLimitPoisha);
      totalFloatPoisha += BigInt(f.currentBalancePoisha);
      totalDeficitPoisha += BigInt(f.replenishmentNeededPoisha);
    }
    let totalVouchersPoisha = 0n;
    for (const v of vouchers) {
      totalVouchersPoisha += BigInt(v.amountPoisha);
    }
    return {
      totalImprestPoisha,
      totalFloatPoisha,
      totalDeficitPoisha,
      totalVouchersPoisha,
    };
  }, [funds, vouchers]);

  return (
    <div className="space-y-4">
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={L('Total imprest limit', 'মোট ইমপ্রেস্ট সীমা')}
          value={money(summary.totalImprestPoisha)}
          hint={L(`${funds.length} active custodian fund(s)`, `${funds.length}টি সক্রিয় তহবিল`)}
          icon={<Coins size={17} />}
        />
        <StatCard
          label={L('Current available float', 'বর্তমান উপলব্ধ ফ্লোট')}
          value={money(summary.totalFloatPoisha)}
          hint={L('Cash on hand across funds', 'সকল তহবিলে নগদ স্থিতি')}
          tone="positive"
          icon={<Wallet size={17} />}
        />
        <StatCard
          label={L('Replenishment deficit', 'পূরণযোগ্য ঘাটতি')}
          value={money(summary.totalDeficitPoisha)}
          hint={L('Top-up needed to restore imprest', 'ইমপ্রেস্ট পূরণে প্রয়োজনীয় অর্থ')}
          tone={summary.totalDeficitPoisha > 0n ? 'warning' : 'neutral'}
          icon={<RefreshCw size={17} />}
        />
        <StatCard
          label={L('Disbursed vouchers', 'পোস্টকৃত ভাউচার')}
          value={money(summary.totalVouchersPoisha)}
          hint={L(`${vouchers.length} posted voucher(s)`, `${vouchers.length}টি পোস্টকৃত ভাউচার`)}
          tone="accent"
          icon={<Banknote size={17} />}
        />
      </div>

      <div className="space-y-4">
        {canPost && funds.length > 0 ? (
          <form onSubmit={handlePostVoucher}>
            <SpreadsheetGrid
              locale={locale}
              title={L('Quick Petty Cash Expense Voucher', 'দ্রুত পেটি ক্যাশ ব্যয় ভাউচার')}
              subtitle={L(
                'Posts DR Expense / CR Petty Cash GL immediately and deducts from active imprest float.',
                'তাৎক্ষণিকভাবে ডেবিট ব্যয় / ক্রেডিট পেটি ক্যাশ জিএল পোস্ট করে এবং ফ্লোট থেকে বিয়োগ করে।',
              )}
              toolbarRight={
                <button type="submit" disabled={busy} className="ql-btn ql-btn-primary ql-btn-sm">
                  <Banknote size={14} /> {L('Post Voucher', 'ভাউচার পোস্ট করুন')}
                </button>
              }
            >
              <table className="ql-sheet w-full min-w-[960px]">
                <thead>
                  <tr>
                    <th className="w-52">{L('Petty Cash Fund', 'পেটি ক্যাশ তহবিল')} *</th>
                    <th className="w-32">{L('Date', 'তারিখ')} *</th>
                    <th className="w-40">{L('Payee', 'প্রাপক')} *</th>
                    <th className="min-w-[210px]">{L('Expense Description', 'ব্যয়ের বিবরণ')} *</th>
                    <th className="w-56">{L('Expense GL Account', 'ব্যয় জিএল হিসাব')} *</th>
                    <th className="w-32 text-right">{L('Amount (BDT)', 'পরিমাণ')} *</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <select
                        value={selectedFundId}
                        onChange={(e) => setSelectedFundId(e.target.value)}
                        className="ql-sheet-select"
                        required
                        disabled={busy}
                      >
                        {funds.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.nameEn} ({L('Avail', 'উপলব্ধ')}: {f.currentBalanceBdt})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        type="date"
                        value={voucherDate}
                        onChange={(e) => setVoucherDate(e.target.value)}
                        className="ql-sheet-input ql-num"
                        required
                        disabled={busy}
                      />
                    </td>
                    <td>
                      <input
                        value={payeeName}
                        onChange={(e) => setPayeeName(e.target.value)}
                        className="ql-sheet-input"
                        placeholder={L('Courier / Tea Vendor', 'কুরিয়ার / বিক্রেতা')}
                        required
                        disabled={busy}
                      />
                    </td>
                    <td>
                      <div className="flex items-center gap-1 pr-1">
                        <input
                          value={descriptionEn}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDescriptionEn(val);
                            if (!expenseAccountId) {
                              const coding = suggestCodingFromDescription(val, expenseAccounts, 'PURCHASE');
                              if (coding?.accountId) setExpenseAccountId(coding.accountId);
                            }
                          }}
                          className="ql-sheet-input"
                          placeholder={L('Dispatch of VAT return…', 'ভ্যাট রিটার্ন প্রেরণ…')}
                          required
                          disabled={busy}
                        />
                        {(() => {
                          const s = suggestCodingFromDescription(descriptionEn, expenseAccounts, 'PURCHASE');
                          return s?.accountId && s.accountId !== expenseAccountId ? (
                            <SheetAutoChip
                              label={s.accountCode ?? 'GL'}
                              title={L('Apply suggested Expense GL', 'প্রস্তাবিত ব্যয় খাতা প্রয়োগ করুন')}
                              onApply={() => setExpenseAccountId(s.accountId!)}
                            />
                          ) : null;
                        })()}
                      </div>
                    </td>
                    <td>
                      <AccountCombobox
                        compact
                        accounts={expenseAccounts}
                        value={expenseAccountId}
                        onChange={setExpenseAccountId}
                        placeholder={L('Expense GL…', 'ব্যয় খাতা…')}
                        ariaLabel={L('Expense GL Account', 'ব্যয় জিএল হিসাব')}
                        disabled={busy}
                      />
                    </td>
                    <td>
                      <input
                        inputMode="decimal"
                        value={voucherAmount}
                        onChange={(e) => setVoucherAmount(normalizeNumericPaste(e.target.value))}
                        className="ql-sheet-input ql-num text-right"
                        placeholder="0.00"
                        required
                        disabled={busy}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </SpreadsheetGrid>
          </form>
        ) : null}

        {canPost ? (
          <details open={funds.length === 0}>
            <summary className="cursor-pointer select-none text-[13px] font-medium text-ql-brand hover:underline">
              {L('Establish New Petty Cash Imprest Fund (ITA 2023 s.30(m))', 'নতুন পেটি ক্যাশ ইমপ্রেস্ট তহবিল স্থাপন করুন')}
            </summary>
            <form onSubmit={handleCreateFund} className="mt-2">
              <SpreadsheetGrid
                locale={locale}
                title={L('Establish Petty Cash Imprest Fund', 'পেটি ক্যাশ ইমপ্রেস্ট তহবিল')}
                subtitle={L(
                  'Enforces ITA 2023 s.30(m) single-voucher cash expenditure cap (default 50,000 BDT, max 100,000 BDT).',
                  'আয়কর আইন ২০২৩ ধারা ৩০(এম) অনুযায়ী একক ভাউচার নগদ ব্যয়ের সীমা কার্যকর করে।',
                )}
                toolbarRight={
                  <button type="submit" disabled={busy} className="ql-btn ql-btn-primary ql-btn-sm">
                    <Plus size={14} /> {L('Create Fund', 'তহবিল তৈরি করুন')}
                  </button>
                }
              >
                <table className="ql-sheet w-full min-w-[960px]">
                  <thead>
                    <tr>
                      <th className="min-w-[180px]">{L('Fund Name', 'তহবিলের নাম')} *</th>
                      <th className="w-56">{L('Petty Cash Asset GL', 'পেটি ক্যাশ অ্যাসেট জিএল')} *</th>
                      <th className="w-32 text-right">{L('Float Limit', 'ফ্লোট সীমা')} *</th>
                      <th className="w-32 text-right">{L('Max Voucher', 'একক সীমা')} *</th>
                      <th className="w-48">{L('Initial Bank (opt.)', 'অর্থায়ন ব্যাংক')}</th>
                      <th className="w-32">{L('Funding Date', 'তারিখ')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <input
                          value={fundName}
                          onChange={(e) => setFundName(e.target.value)}
                          className="ql-sheet-input"
                          placeholder={L('Dhaka HQ Office Float', 'ঢাকা প্রধান কার্যালয়')}
                          required
                          disabled={busy}
                        />
                      </td>
                      <td>
                        <AccountCombobox
                          compact
                          accounts={assetAccounts}
                          value={glAccountId}
                          onChange={setGlAccountId}
                          placeholder={L('Asset GL…', 'অ্যাসেট জিএল…')}
                          ariaLabel={L('Petty Cash Asset GL Account', 'পেটি ক্যাশ অ্যাসেট জিএল হিসাব')}
                          disabled={busy}
                        />
                      </td>
                      <td>
                        <input
                          inputMode="decimal"
                          value={imprestLimit}
                          onChange={(e) => setImprestLimit(normalizeNumericPaste(e.target.value))}
                          className="ql-sheet-input ql-num text-right"
                          required
                          disabled={busy}
                        />
                      </td>
                      <td>
                        <input
                          inputMode="decimal"
                          value={maxVoucherLimit}
                          onChange={(e) => setMaxVoucherLimit(normalizeNumericPaste(e.target.value))}
                          className="ql-sheet-input ql-num text-right"
                          required
                          disabled={busy}
                        />
                      </td>
                      <td>
                        <select
                          value={fundingBankAccountId}
                          onChange={(e) => setFundingBankAccountId(e.target.value)}
                          className="ql-sheet-select"
                          disabled={busy}
                        >
                          <option value="">{L('Fund later…', 'পরে অর্থায়ন…')}</option>
                          {banks.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.glAccountCode})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          type="date"
                          value={fundingDate}
                          onChange={(e) => setFundingDate(e.target.value)}
                          className="ql-sheet-input ql-num"
                          disabled={busy || !fundingBankAccountId}
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </SpreadsheetGrid>
            </form>
          </details>
        ) : null}
      </div>

      <section className="ql-apple-card overflow-hidden">
        <div className="ql-card-header">
          <div>
            <h3 className="text-base font-semibold text-ql-ink">
              {L('Active Petty Cash Funds & Top-Up Replenishment', 'সক্রিয় পেটি ক্যাশ তহবিল ও টপ-আপ রিপ্লেনিশমেন্ট')}
            </h3>
          </div>
          <span className="ql-badge ql-badge-success">
            <ShieldCheck size={13} /> {L('ITA s.30(m) Cap Enforced', 'ধারা ৩০(এম) সীমা কার্যকর')}
          </span>
        </div>
        {loading ? (
          <div className="space-y-3 p-6" aria-busy="true" aria-label={L('Loading petty cash funds', 'পেটি ক্যাশ তহবিল লোড হচ্ছে')}>
            <div className="ql-skeleton h-9 w-full" />
            <div className="ql-skeleton h-9 w-5/6" />
          </div>
        ) : funds.length === 0 ? (
          <div className="p-6 text-[13px] text-ql-ink-muted">
            {L('No imprest petty cash funds created yet.', 'এখনও কোনো ইমপ্রেস্ট পেটি ক্যাশ তহবিল তৈরি হয়নি।')}
          </div>
        ) : (
          <DataTableContainer>
            <table className="ql-table w-full min-w-[820px] text-left text-xs">
              <caption className="sr-only">
                {L('Active petty cash funds and top-up replenishment ledger', 'সক্রিয় পেটি ক্যাশ তহবিল ও রিপ্লেনিশমেন্ট তালিকা')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{L('Fund Name', 'তহবিলের নাম')}</th>
                  <th scope="col">{L('Custodian', 'তত্ত্বাবধায়ক')}</th>
                  <th scope="col">{L('GL Account', 'জিএল হিসাব')}</th>
                  <th scope="col" className="text-right">{L('Imprest Limit', 'ইমপ্রেস্ট সীমা')}</th>
                  <th scope="col" className="text-right">{L('Voucher Cap', 'ভাউচার সীমা')}</th>
                  <th scope="col" className="text-right">{L('Current Float', 'বর্তমান ফ্লোট')}</th>
                  <th scope="col" className="text-right">{L('Deficit / Top-up', 'ঘাটতি / টপ-আপ')}</th>
                  <th scope="col" className="text-right">{L('Action', 'পদক্ষেপ')}</th>
                </tr>
              </thead>
              <tbody>
                {funds.map((fund) => (
                  <tr key={fund.id}>
                    <td className="font-semibold text-ql-ink">{fund.nameEn}</td>
                    <td className="text-ql-ink-muted">{fund.custodianName}</td>
                    <td className="ql-num text-ql-ink-muted">{fund.glAccountCode} · {fund.glAccountName}</td>
                    <td className="ql-num text-right">{fund.imprestLimitBdt}</td>
                    <td className="ql-num text-right">{fund.maxVoucherBdt}</td>
                    <td className="ql-num text-right font-semibold text-ql-success">
                      {fund.currentBalanceBdt}
                    </td>
                    <td className="ql-num text-right text-ql-warning">
                      {fund.replenishmentNeededBdt}
                    </td>
                    <td className="text-right">
                      {canPost && BigInt(fund.replenishmentNeededPoisha) > 0n ? (
                        <button
                          type="button"
                          onClick={() => void handleReplenish(fund)}
                          disabled={busy}
                          className="ql-btn ql-btn-secondary min-h-9 px-3 text-xs"
                        >
                          <RefreshCw size={12} /> {L('Replenish Float', 'ফ্লোট পূরণ করুন')}
                        </button>
                      ) : (
                        <span className="text-xs text-ql-ink-muted">{L('Full float', 'পূর্ণ ফ্লোট')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        )}
      </section>

      {vouchers.length > 0 ? (
        <section className="ql-apple-card overflow-hidden">
          <div className="ql-card-header">
            <div>
              <h3 className="text-base font-semibold text-ql-ink">
                {L('Posted Petty Cash Vouchers', 'পোস্টকৃত পেটি ক্যাশ ভাউচারসমূহ')}
              </h3>
            </div>
          </div>
          <DataTableContainer>
            <table className="ql-table w-full min-w-[760px] text-left text-xs">
              <caption className="sr-only">
                {L('Posted petty cash disbursement vouchers', 'পোস্টকৃত পেটি ক্যাশ ব্যয় ভাউচার তালিকা')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{L('Voucher #', 'ভাউচার #')}</th>
                  <th scope="col">{L('Date', 'তারিখ')}</th>
                  <th scope="col">{L('Fund', 'তহবিল')}</th>
                  <th scope="col">{L('Payee & Description', 'প্রাপক ও বিবরণ')}</th>
                  <th scope="col">{L('Expense GL', 'ব্যয় জিএল')}</th>
                  <th scope="col" className="text-right">{L('Amount (BDT)', 'পরিমাণ (টাকা)')}</th>
                  <th scope="col">{L('Journal', 'জার্নাল')}</th>
                </tr>
              </thead>
              <tbody>
                {vouchers.map((v) => (
                  <tr key={v.id}>
                    <td className="ql-num font-semibold text-ql-ink">{v.voucherNo}</td>
                    <td className="ql-num text-ql-ink-muted">{formatDate(v.voucherDate)}</td>
                    <td className="text-ql-ink-muted">{v.fundName}</td>
                    <td className="text-ql-ink-muted">
                      <span className="font-medium text-ql-ink">{v.payeeName}</span> — {v.descriptionEn}
                    </td>
                    <td className="ql-num text-ql-ink-muted">{v.expenseAccountCode} · {v.expenseAccountName}</td>
                    <td className="ql-num text-right font-semibold text-ql-ink">
                      {v.amountBdt}
                    </td>
                    <td className="ql-num text-ql-ink-muted">{v.journalNumber ?? v.journalId.slice(0, 8)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        </section>
      ) : null}
    </div>
  );
}
export default PettyCashPanel;
