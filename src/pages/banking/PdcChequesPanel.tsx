import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Clock3, FileCheck2, Plus, Send, ShieldAlert } from 'lucide-react';
import { localized, type Locale } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { DataTableContainer } from '../../components/ui/DataTable';
import { AccountCombobox } from '../../components/ui/AccountCombobox';
import { SpreadsheetGrid } from '../../components/ui/SpreadsheetGrid';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { normalizeNumericPaste } from '../../core/automation/entryAutomation';
import { bankingApi, type PdcCheque, type PdcStatus } from '../../banking/api';
import type { Party } from '../../masters/api';
import type { BankAccount, SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';
import { formatDate, StatCard } from './bankingUi';

function pdcBadge(status: PdcStatus, locale: Locale) {
  const label = humanizeEnumLabel(status, locale);
  switch (status) {
    case 'CLEARED':
      return <span className="ql-badge ql-badge-success">{label}</span>;
    case 'BOUNCED':
    case 'CANCELLED':
      return <span className="ql-badge ql-badge-danger">{label}</span>;
    case 'DEPOSITED_IN_CLEARING':
      return <span className="ql-badge ql-badge-brand">{label}</span>;
    default:
      return <span className="ql-badge ql-badge-warning">{label}</span>;
  }
}

export function PdcChequesPanel({
  companyId,
  banks,
  accounts,
  parties,
  selectedBankId,
  canPost,
  refreshKey,
  onChanged,
}: {
  companyId: string;
  banks: BankAccount[];
  accounts: SetupAccount[];
  parties: Party[];
  selectedBankId: string;
  canPost: boolean;
  refreshKey: number;
  onChanged: () => void;
}) {
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [cheques, setCheques] = useState<PdcCheque[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const [direction, setDirection] = useState<'INBOUND' | 'OUTBOUND'>('INBOUND');
  const [chequeNumber, setChequeNumber] = useState('');
  const [issueOrReceiptDate, setIssueOrReceiptDate] = useState(today);
  const [chequeDate, setChequeDate] = useState(today);
  const [bankAccountId, setBankAccountId] = useState(selectedBankId);
  const [clearingAccountId, setClearingAccountId] = useState('');
  const [partyId, setPartyId] = useState('');
  const [amount, setAmount] = useState('');
  const [drawerBankName, setDrawerBankName] = useState('');
  const [drawerBranchName, setDrawerBranchName] = useState('');
  const [routingNumber, setRoutingNumber] = useState('');

  const [actionTargetId, setActionTargetId] = useState<string | null>(null);
  const [actionMode, setActionMode] = useState<'CLEAR' | 'BOUNCE' | null>(null);
  const [actionDate, setActionDate] = useState(today);
  const [bacpsBatchNo, setBacpsBatchNo] = useState('');
  const [bounceReason, setBounceReason] = useState('');

  const postableAccounts = accounts.filter((a) => a.isActive);
  const filteredParties = parties.filter((p) =>
    direction === 'INBOUND' ? p.type === 'CUSTOMER' || p.type === 'BOTH' : p.type === 'SUPPLIER' || p.type === 'BOTH',
  );

  const loadCheques = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await bankingApi.pdcCheques(companyId);
      setCheques(res.cheques);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadCheques();
  }, [loadCheques, refreshKey]);

  useEffect(() => {
    if (selectedBankId) setBankAccountId(selectedBankId);
  }, [selectedBankId]);

  const handleRegister = async (event: FormEvent) => {
    event.preventDefault();
    if (!canPost) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await bankingApi.registerPdcCheque(companyId, {
        direction,
        chequeNumber,
        chequeDate,
        issueOrReceiptDate,
        bankAccountId,
        clearingAccountId: clearingAccountId || null,
        partyId,
        amount,
        drawerBankName,
        drawerBranchName: drawerBranchName || null,
        routingNumber: routingNumber || null,
      });
      setNotice(
        L(
          `Registered cheque #${res.cheque.chequeNumber} (${res.cheque.amountBdt} BDT) and posted clearing journal.`,
          `চেক #${res.cheque.chequeNumber} (${res.cheque.amountBdt} টাকা) নিবন্ধিত এবং ক্লিয়ারিং জার্নাল পোস্ট হয়েছে।`,
        ),
      );
      setChequeNumber('');
      setAmount('');
      setDrawerBankName('');
      setDrawerBranchName('');
      setRoutingNumber('');
      await loadCheques();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const handleDeposit = async (cheque: PdcCheque) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await bankingApi.depositPdcCheque(companyId, cheque.id, `BACPS-${today.replace(/-/g, '')}`);
      setNotice(L(`Cheque #${cheque.chequeNumber} deposited to BACPS clearing.`, `চেক #${cheque.chequeNumber} বিএসিপিএস ক্লিয়ারিংয়ে জমা হয়েছে।`));
      await loadCheques();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAction = async (event: FormEvent) => {
    event.preventDefault();
    if (!actionTargetId || !actionMode) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (actionMode === 'CLEAR') {
        const res = await bankingApi.clearPdcCheque(companyId, actionTargetId, {
          clearingDate: actionDate,
          bacpsBatchNo: bacpsBatchNo || null,
        });
        setNotice(L(`Cheque #${res.cheque.chequeNumber} cleared to bank GL.`, `চেক #${res.cheque.chequeNumber} ব্যাংক জিএল-এ ক্লিয়ার হয়েছে।`));
      } else {
        const res = await bankingApi.bouncePdcCheque(companyId, actionTargetId, {
          bounceDate: actionDate,
          reason: bounceReason,
        });
        setNotice(L(`Cheque #${res.cheque.chequeNumber} marked BOUNCED and initial entry reversed.`, `চেক #${res.cheque.chequeNumber} বাউন্স হিসেবে চিহ্নিত এবং প্রাথমিক এন্ট্রি রিভার্স হয়েছে।`));
      }
      setActionTargetId(null);
      setActionMode(null);
      setBounceReason('');
      setBacpsBatchNo('');
      await loadCheques();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const summary = useMemo(() => {
    let inClearingPoisha = 0n;
    let inClearingCount = 0;
    let inboundActivePoisha = 0n;
    let outboundActivePoisha = 0n;
    let clearedCount = 0;
    let bouncedCount = 0;
    for (const chq of cheques) {
      const amt = BigInt(chq.amountPoisha);
      if (chq.status === 'CLEARED') clearedCount += 1;
      if (chq.status === 'BOUNCED') bouncedCount += 1;
      if (chq.status === 'IN_HAND' || chq.status === 'ISSUED_PENDING' || chq.status === 'DEPOSITED_IN_CLEARING') {
        inClearingPoisha += amt;
        inClearingCount += 1;
        if (chq.direction === 'INBOUND') inboundActivePoisha += amt;
        else outboundActivePoisha += amt;
      }
    }
    return {
      inClearingPoisha,
      inClearingCount,
      inboundActivePoisha,
      outboundActivePoisha,
      clearedCount,
      bouncedCount,
    };
  }, [cheques]);

  return (
    <div className="space-y-4">
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={L('Open clearing exposure', 'চলমান ক্লিয়ারিং পরিমাণ')}
          value={money(summary.inClearingPoisha)}
          hint={L(`${summary.inClearingCount} active post-dated cheque(s)`, `${summary.inClearingCount}টি সক্রিয় পিডিসি চেক`)}
          icon={<Clock3 size={17} />}
        />
        <StatCard
          label={L('Inbound receivable PDC', 'প্রাপ্তব্য পিডিসি চেক')}
          value={money(summary.inboundActivePoisha)}
          hint={L('Pending deposit / BACPS clearing', 'জমা ও ক্লিয়ারিংয়ের অপেক্ষায়')}
          tone="accent"
          icon={<ArrowDownLeft size={17} />}
        />
        <StatCard
          label={L('Outbound issued PDC', 'প্রদত্ত পিডিসি চেক')}
          value={money(summary.outboundActivePoisha)}
          hint={L('Unpresented vendor instruments', 'উপস্থাপনের অপেক্ষায় চেক')}
          tone="warning"
          icon={<ArrowUpRight size={17} />}
        />
        <StatCard
          label={L('Settled / dishonored', 'নিষ্পত্তি / বাউন্স')}
          value={`${summary.clearedCount} / ${summary.bouncedCount}`}
          hint={L('Cleared to bank GL / bounced reversed', 'ব্যাংক জিএলে ক্লিয়ার / বাউন্স রিভার্সড')}
          tone={summary.bouncedCount > 0 ? 'negative' : 'positive'}
          icon={<CheckCircle2 size={17} />}
        />
      </div>

      {canPost ? (
        <form onSubmit={handleRegister}>
          <SpreadsheetGrid
            locale={locale}
            title={L('Quick Register PDC Instrument', 'দ্রুত পিডিসি চেক নিবন্ধন')}
            subtitle={L(
              'Registers the cheque in the clearing subledger and posts the initial AR/AP clearing journal. Settlement to the bank GL occurs upon clearing.',
              'ক্লিয়ারিং সাবলেজারে চেক নিবন্ধন করে এবং প্রাথমিক এআর/এপি ক্লিয়ারিং জার্নাল পোস্ট করে। মেয়াদপূর্তিতে ক্লিয়ার হলেই ব্যাংক জিএলে নিষ্পত্তি হয়।',
            )}
            toolbarRight={
              <button type="submit" disabled={busy} className="ql-btn ql-btn-primary ql-btn-sm">
                <Plus size={14} aria-hidden="true" /> {busy ? L('Registering…', 'নিবন্ধন হচ্ছে…') : L('Register Cheque', 'চেক নিবন্ধন করুন')}
              </button>
            }
          >
            <table className="ql-sheet w-full min-w-[1160px]">
              <thead>
                <tr>
                  <th className="w-36">{L('Direction', 'ধরন')} *</th>
                  <th className="w-32">{L('Cheque No.', 'চেক নম্বর')} *</th>
                  <th className="w-32">{L('Issue / Recv Date', 'প্রাপ্তি তারিখ')} *</th>
                  <th className="w-32">{L('Maturity Date', 'মেয়াদপূর্তি')} *</th>
                  <th className="w-44">{L('Party', 'পক্ষ')} *</th>
                  <th className="w-28 text-right">{L('Amount (BDT)', 'পরিমাণ')} *</th>
                  <th className="w-40">{L('Target Bank', 'ব্যাংক')} *</th>
                  <th className="w-40">{L('Drawer Bank', 'ড্রয়ার ব্যাংক')} *</th>
                  <th className="w-40">{L('Branch & Routing', 'শাখা ও রাউটিং')}</th>
                  <th className="w-44">{L('Clearing GL (opt.)', 'ক্লিয়ারিং খাতা')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <select
                      value={direction}
                      onChange={(e) => {
                        setDirection(e.target.value as 'INBOUND' | 'OUTBOUND');
                        setPartyId('');
                      }}
                      className="ql-sheet-select"
                      disabled={busy}
                    >
                      <option value="INBOUND">{L('Inbound (Receipt)', 'ইনবাউন্ড (রসিদ)')}</option>
                      <option value="OUTBOUND">{L('Outbound (Payment)', 'আউটবাউন্ড (পরিশোধ)')}</option>
                    </select>
                  </td>
                  <td>
                    <input
                      value={chequeNumber}
                      onChange={(e) => setChequeNumber(e.target.value)}
                      className="ql-sheet-input ql-num"
                      placeholder="CHQ-884920"
                      required
                      disabled={busy}
                    />
                  </td>
                  <td>
                    <input
                      type="date"
                      value={issueOrReceiptDate}
                      onChange={(e) => setIssueOrReceiptDate(e.target.value)}
                      className="ql-sheet-input ql-num"
                      required
                      disabled={busy}
                    />
                  </td>
                  <td>
                    <input
                      type="date"
                      value={chequeDate}
                      onChange={(e) => setChequeDate(e.target.value)}
                      className="ql-sheet-input ql-num"
                      required
                      disabled={busy}
                    />
                  </td>
                  <td>
                    <select
                      value={partyId}
                      onChange={(e) => setPartyId(e.target.value)}
                      className="ql-sheet-select"
                      required
                      disabled={busy}
                    >
                      <option value="">{L('Select party…', 'পক্ষ নির্বাচন…')}</option>
                      {filteredParties.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.nameEn}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      inputMode="decimal"
                      value={amount}
                      onChange={(e) => setAmount(normalizeNumericPaste(e.target.value))}
                      className="ql-sheet-input ql-num text-right"
                      placeholder="0.00"
                      required
                      disabled={busy}
                    />
                  </td>
                  <td>
                    <select
                      value={bankAccountId}
                      onChange={(e) => setBankAccountId(e.target.value)}
                      className="ql-sheet-select"
                      required
                      disabled={busy}
                    >
                      {banks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.glAccountCode})
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      value={drawerBankName}
                      onChange={(e) => setDrawerBankName(e.target.value)}
                      className="ql-sheet-input"
                      placeholder="City Bank PLC"
                      required
                      disabled={busy}
                    />
                  </td>
                  <td>
                    <div className="flex flex-col">
                      <input
                        value={drawerBranchName}
                        onChange={(e) => setDrawerBranchName(e.target.value)}
                        className="ql-sheet-input text-[12px]"
                        placeholder={L('Branch', 'শাখা')}
                        disabled={busy}
                      />
                      <input
                        value={routingNumber}
                        onChange={(e) => setRoutingNumber(e.target.value)}
                        className="ql-sheet-input ql-num border-t border-ql-border/50 text-[12px]"
                        placeholder={L('9-digit routing', 'রাউটিং নম্বর')}
                        disabled={busy}
                      />
                    </div>
                  </td>
                  <td>
                    <AccountCombobox
                      compact
                      accounts={postableAccounts}
                      value={clearingAccountId}
                      onChange={setClearingAccountId}
                      placeholder={L('Auto clearing GL', 'স্বয়ংক্রিয় ক্লিয়ারিং')}
                      ariaLabel={L('Clearing GL Account', 'ক্লিয়ারিং জিএল হিসাব')}
                      disabled={busy}
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </SpreadsheetGrid>
        </form>
      ) : null}

      {actionTargetId && actionMode ? (
        <form onSubmit={handleConfirmAction} className="ql-apple-card border-ql-accent/40 bg-ql-surface-muted/40 p-4 space-y-3">
          <h3 className="text-[15px] font-semibold text-ql-ink">
            {actionMode === 'CLEAR'
              ? L('Confirm BACPS Cheque Clearance', 'বিএসিপিএস চেক ক্লিয়ারেন্স নিশ্চিত করুন')
              : L('Record Dishonored / Bounced Cheque', 'ডিজঅনার / বাউন্স চেক রেকর্ড করুন')}
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={actionMode === 'CLEAR' ? L('Clearing Date', 'ক্লিয়ারিং তারিখ') : L('Bounce Date', 'বাউন্স তারিখ')} required>
              <input
                type="date"
                value={actionDate}
                onChange={(e) => setActionDate(e.target.value)}
                className={`${INPUT_CLASS} ql-num`}
                required
              />
            </Field>
            {actionMode === 'CLEAR' ? (
              <Field label={L('BACPS Batch Reference', 'বিএসিপিএস ব্যাচ রেফারেন্স')}>
                <input
                  value={bacpsBatchNo}
                  onChange={(e) => setBacpsBatchNo(e.target.value)}
                  className={INPUT_CLASS}
                  placeholder="e.g. BACPS-HV-2026"
                />
              </Field>
            ) : (
              <Field label={L('Dishonor / Bounce Reason', 'বাউন্সের কারণ')} required>
                <input
                  value={bounceReason}
                  onChange={(e) => setBounceReason(e.target.value)}
                  className={INPUT_CLASS}
                  placeholder="e.g. Insufficient funds / Refer to drawer"
                  required
                />
              </Field>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="submit" disabled={busy} className="ql-btn ql-btn-primary min-h-9 text-xs">
              {actionMode === 'CLEAR' ? L('Post Clearance Journal', 'ক্লিয়ারেন্স জার্নাল পোস্ট করুন') : L('Reverse & Mark Bounced', 'রিভার্স এবং বাউন্স চিহ্নিত করুন')}
            </button>
            <button
              type="button"
              onClick={() => {
                setActionTargetId(null);
                setActionMode(null);
              }}
              className="ql-btn ql-btn-secondary min-h-9 text-xs"
            >
              {L('Cancel', 'বাতিল')}
            </button>
          </div>
        </form>
      ) : null}

      <section className="ql-apple-card overflow-hidden">
        <div className="ql-card-header">
          <div>
            <h3 className="text-[18px] font-semibold text-ql-ink">
              {L('Post-Dated Cheques & Clearing Register', 'পোস্ট-ডেটেড চেক ও ক্লিয়ারিং রেজিস্টার')}
            </h3>
          </div>
          <span className="ql-badge ql-badge-neutral ql-num">{cheques.length} {L('instruments', 'চেক')}</span>
        </div>

        {loading ? (
          <div className="space-y-2 p-4" aria-busy="true">
            <div className="ql-skeleton h-9 w-full" />
            <div className="ql-skeleton h-9 w-full" />
            <div className="ql-skeleton h-9 w-3/4" />
          </div>
        ) : cheques.length === 0 ? (
          <div className="p-6 text-[13px] text-ql-ink-muted">
            {L('No post-dated cheques registered yet.', 'এখনও কোনো পোস্ট-ডেটেড চেক নিবন্ধিত হয়নি।')}
          </div>
        ) : (
          <DataTableContainer>
            <table className="ql-table w-full min-w-[960px] text-left text-xs">
              <caption className="sr-only">{L('Post-dated cheques and BACPS clearing register', 'পোস্ট-ডেটেড চেক ও ক্লিয়ারিং রেজিস্টার')}</caption>
              <thead>
                <tr>
                  <th scope="col">{L('Cheque #', 'চেক #')}</th>
                  <th scope="col">{L('Direction', 'ধরন')}</th>
                  <th scope="col">{L('Party', 'পক্ষ')}</th>
                  <th scope="col">{L('Drawer Bank', 'ড্রয়ার ব্যাংক')}</th>
                  <th scope="col">{L('Issue / Receipt', 'ইস্যু / প্রাপ্তি')}</th>
                  <th scope="col">{L('Maturity Date', 'মেয়াদপূর্তি')}</th>
                  <th scope="col" className="text-right">{L('Amount (BDT)', 'পরিমাণ (টাকা)')}</th>
                  <th scope="col">{L('Status', 'অবস্থা')}</th>
                  <th scope="col" className="text-right">{L('Actions', 'পদক্ষেপ')}</th>
                </tr>
              </thead>
              <tbody>
                {cheques.map((chq) => (
                  <tr key={chq.id}>
                    <td className="ql-num font-semibold text-ql-ink">
                      {chq.chequeNumber}
                      {chq.bacpsBatchNo ? (
                        <span className="block text-xs font-normal text-ql-ink-muted">{chq.bacpsBatchNo}</span>
                      ) : null}
                    </td>
                    <td>
                      <span className={`ql-badge ${chq.direction === 'INBOUND' ? 'ql-badge-brand' : 'ql-badge-neutral'}`}>
                        {chq.direction === 'INBOUND' ? L('Received', 'প্রাপ্ত') : chq.direction === 'OUTBOUND' ? L('Issued', 'প্রদত্ত') : humanizeEnumLabel(chq.direction, locale)}
                      </span>
                    </td>
                    <td className="font-medium text-ql-ink">{chq.partyName}</td>
                    <td>
                      {chq.drawerBankName}
                      {chq.drawerBranchName ? <span className="text-ql-ink-muted"> · {chq.drawerBranchName}</span> : null}
                    </td>
                    <td className="ql-num">{formatDate(chq.issueOrReceiptDate)}</td>
                    <td className="ql-num font-semibold">{formatDate(chq.chequeDate)}</td>
                    <td className="text-right ql-num font-semibold text-ql-ink">
                      {chq.amountBdt}
                    </td>
                    <td>
                      {pdcBadge(chq.status, locale)}
                      {chq.bounceReason ? (
                        <span className="mt-1 block text-xs text-ql-danger">{chq.bounceReason}</span>
                      ) : null}
                    </td>
                    <td className="text-right">
                      {canPost && (chq.status === 'IN_HAND' || chq.status === 'ISSUED_PENDING' || chq.status === 'DEPOSITED_IN_CLEARING') ? (
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {(chq.status === 'IN_HAND' || chq.status === 'ISSUED_PENDING') && (
                            <button
                              type="button"
                              onClick={() => void handleDeposit(chq)}
                              disabled={busy}
                              className="ql-btn ql-btn-secondary min-h-9 px-2.5 text-xs"
                            >
                              <Send size={12} aria-hidden="true" /> {L('Deposit', 'জমা')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setActionTargetId(chq.id);
                              setActionMode('CLEAR');
                              setActionDate(chq.chequeDate > today ? chq.chequeDate : today);
                            }}
                            disabled={busy}
                            className="ql-btn ql-btn-primary min-h-9 px-2.5 text-xs"
                          >
                            <CheckCircle2 size={12} aria-hidden="true" /> {L('Clear', 'ক্লিয়ার')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActionTargetId(chq.id);
                              setActionMode('BOUNCE');
                              setActionDate(today);
                            }}
                            disabled={busy}
                            className="ql-btn ql-btn-secondary min-h-9 px-2.5 text-xs text-ql-danger"
                          >
                            <ShieldAlert size={12} aria-hidden="true" /> {L('Bounce', 'বাউন্স')}
                          </button>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-ql-ink-muted">
                          <FileCheck2 size={12} aria-hidden="true" /> {humanizeEnumLabel(chq.status, locale)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        )}
      </section>
    </div>
  );
}
export default PdcChequesPanel;
