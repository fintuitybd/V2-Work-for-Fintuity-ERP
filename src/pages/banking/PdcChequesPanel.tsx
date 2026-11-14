import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, FileCheck2, Loader2, Plus, Send, ShieldAlert } from 'lucide-react';
import { localized, type Locale } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { bankingApi, type PdcCheque, type PdcStatus } from '../../banking/api';
import type { Party } from '../../masters/api';
import type { BankAccount, SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';
import { formatDate } from './bankingUi';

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
  const { locale } = usePreferences();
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

  return (
    <div className="space-y-4">
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      {canPost ? (
        <form onSubmit={handleRegister} className="ql-card p-5 space-y-4">
          <div>
            <p className="ql-kicker">{L('BACPS Clearing & Post-Dated Cheques', 'বিএসিপিএস ক্লিয়ারিং ও পোস্ট-ডেটেড চেক')}</p>
            <h2 className="mt-1 text-[18px] font-semibold text-ink-900">
              {L('Register Inbound or Outbound Cheque Instrument', 'ইনবাউন্ড বা আউটবাউন্ড চেক নিবন্ধন করুন')}
            </h2>
            <p className="mt-1 text-[13px] text-ink-500">
              {L(
                'Registers the cheque in the clearing subledger and posts the initial AR/AP clearing journal. Settlement to the bank GL occurs only when cleared on or after maturity date.',
                'ক্লিয়ারিং সাবলেজারে চেক নিবন্ধন করে এবং প্রাথমিক এআর/এপি ক্লিয়ারিং জার্নাল পোস্ট করে। মেয়াদপূর্তির তারিখে বা পরে ক্লিয়ার হলেই কেবল ব্যাংক জিএলে নিষ্পত্তি হয়।',
              )}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={L('Direction', 'ধরন')} required>
              <select
                value={direction}
                onChange={(e) => {
                  setDirection(e.target.value as 'INBOUND' | 'OUTBOUND');
                  setPartyId('');
                }}
                className={INPUT_CLASS}
                disabled={busy}
              >
                <option value="INBOUND">{L('Inbound (Customer Receipt)', 'ইনবাউন্ড (গ্রাহক রসিদ)')}</option>
                <option value="OUTBOUND">{L('Outbound (Supplier Payment)', 'আউটবাউন্ড (সরবরাহকারী পরিশোধ)')}</option>
              </select>
            </Field>
            <Field label={L('Cheque Number', 'চেক নম্বর')} required>
              <input
                value={chequeNumber}
                onChange={(e) => setChequeNumber(e.target.value)}
                className={INPUT_CLASS}
                placeholder="e.g. CHQ-884920"
                required
                disabled={busy}
              />
            </Field>
            <Field label={L('Issue / Receipt Date', 'ইস্যু / প্রাপ্তির তারিখ')} required>
              <input
                type="date"
                value={issueOrReceiptDate}
                onChange={(e) => setIssueOrReceiptDate(e.target.value)}
                className={INPUT_CLASS}
                required
                disabled={busy}
              />
            </Field>
            <Field label={L('Cheque Maturity Date', 'চেকের মেয়াদপূর্তির তারিখ')} required>
              <input
                type="date"
                value={chequeDate}
                onChange={(e) => setChequeDate(e.target.value)}
                className={INPUT_CLASS}
                required
                disabled={busy}
              />
            </Field>
            <Field label={L('Party (Customer / Supplier)', 'পক্ষ (গ্রাহক / সরবরাহকারী)')} required>
              <select
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                className={INPUT_CLASS}
                required
                disabled={busy}
              >
                <option value="">{L('Select party…', 'পক্ষ নির্বাচন করুন…')}</option>
                {filteredParties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.nameEn}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={L('Amount (BDT)', 'পরিমাণ (টাকা)')} required>
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={INPUT_CLASS}
                placeholder="0.00"
                required
                disabled={busy}
              />
            </Field>
            <Field label={L('Target Bank Account', 'লক্ষ্য ব্যাংক হিসাব')} required>
              <select
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
                className={INPUT_CLASS}
                required
                disabled={busy}
              >
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.glAccountCode})
                  </option>
                ))}
              </select>
            </Field>
            <Field label={L('Clearing GL Account (optional)', 'ক্লিয়ারিং জিএল হিসাব (ঐচ্ছিক)')}>
              <select
                value={clearingAccountId}
                onChange={(e) => setClearingAccountId(e.target.value)}
                className={INPUT_CLASS}
                disabled={busy}
              >
                <option value="">{L('Auto-select clearing account', 'স্বয়ংক্রিয় ক্লিয়ারিং হিসাব')}</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.nameEn}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={L('Drawer Bank Name', 'ড্রয়ার ব্যাংকের নাম')} required>
              <input
                value={drawerBankName}
                onChange={(e) => setDrawerBankName(e.target.value)}
                className={INPUT_CLASS}
                placeholder="e.g. City Bank PLC"
                required
                disabled={busy}
              />
            </Field>
            <Field label={L('Drawer Branch', 'ড্রয়ার শাখা')}>
              <input
                value={drawerBranchName}
                onChange={(e) => setDrawerBranchName(e.target.value)}
                className={INPUT_CLASS}
                placeholder="e.g. Gulshan Avenue"
                disabled={busy}
              />
            </Field>
            <Field label={L('Routing Number', 'রাউটিং নম্বর')}>
              <input
                value={routingNumber}
                onChange={(e) => setRoutingNumber(e.target.value)}
                className={INPUT_CLASS}
                placeholder="9-digit routing no"
                disabled={busy}
              />
            </Field>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={busy} className="ql-btn ql-btn-primary min-h-10 text-[13px]">
              <Plus size={15} /> {busy ? L('Registering…', 'নিবন্ধন হচ্ছে…') : L('Register PDC Instrument', 'পিডিসি চেক নিবন্ধন করুন')}
            </button>
          </div>
        </form>
      ) : null}

      {actionTargetId && actionMode ? (
        <form onSubmit={handleConfirmAction} className="ql-card border-brand/40 bg-surface-2/40 p-4 space-y-3">
          <h3 className="text-[15px] font-semibold text-ink-900">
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
                className={INPUT_CLASS}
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
            <button type="submit" disabled={busy} className="ql-btn ql-btn-primary min-h-9 text-[12px]">
              {actionMode === 'CLEAR' ? L('Post Clearance Journal', 'ক্লিয়ারেন্স জার্নাল পোস্ট করুন') : L('Reverse & Mark Bounced', 'রিভার্স এবং বাউন্স চিহ্নিত করুন')}
            </button>
            <button
              type="button"
              onClick={() => {
                setActionTargetId(null);
                setActionMode(null);
              }}
              className="ql-btn ql-btn-ghost min-h-9 text-[12px]"
            >
              {L('Cancel', 'বাতিল')}
            </button>
          </div>
        </form>
      ) : null}

      <section className="ql-card overflow-hidden">
        <div className="ql-card-header">
          <div>
            <p className="ql-kicker">{L('Cheque Subledger', 'চেক সাবলেজার')}</p>
            <h3 className="mt-1 text-[18px] font-semibold text-ink-900">
              {L('Post-Dated Cheques & Clearing Register', 'পোস্ট-ডেটেড চেক ও ক্লিয়ারিং রেজিস্টার')}
            </h3>
          </div>
          <span className="ql-badge ql-badge-neutral">{cheques.length} {L('instruments', 'চেক')}</span>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 p-6 text-[13px] text-ink-500">
            <Loader2 size={16} className="animate-spin" /> {L('Loading cheque register…', 'চেক রেজিস্টার লোড হচ্ছে…')}
          </div>
        ) : cheques.length === 0 ? (
          <div className="p-6 text-[13px] text-ink-500">
            {L('No post-dated cheques registered yet.', 'এখনও কোনো পোস্ট-ডেটেড চেক নিবন্ধিত হয়নি।')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-[12px]">
              <thead className="bg-surface-2/60 text-ink-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">{L('Cheque #', 'চেক #')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Direction', 'ধরন')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Party', 'পক্ষ')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Drawer Bank', 'ড্রয়ার ব্যাংক')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Issue / Receipt', 'ইস্যু / প্রাপ্তি')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Maturity Date', 'মেয়াদপূর্তি')}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{L('Amount (BDT)', 'পরিমাণ (টাকা)')}</th>
                  <th className="px-3 py-2.5 font-semibold">{L('Status', 'অবস্থা')}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{L('Actions', 'পদক্ষেপ')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {cheques.map((chq) => (
                  <tr key={chq.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold text-ink-900">
                      {chq.chequeNumber}
                      {chq.bacpsBatchNo ? (
                        <span className="block text-[11px] font-normal text-ink-500">{chq.bacpsBatchNo}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`ql-badge ${chq.direction === 'INBOUND' ? 'ql-badge-brand' : 'ql-badge-neutral'}`}>
                        {chq.direction === 'INBOUND' ? L('Received', 'প্রাপ্ত') : chq.direction === 'OUTBOUND' ? L('Issued', 'প্রদত্ত') : humanizeEnumLabel(chq.direction, locale)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-medium text-ink-900">{chq.partyName}</td>
                    <td className="px-3 py-2.5">
                      {chq.drawerBankName}
                      {chq.drawerBranchName ? <span className="text-ink-500"> · {chq.drawerBranchName}</span> : null}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatDate(chq.issueOrReceiptDate)}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums font-semibold">{formatDate(chq.chequeDate)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-ink-900">
                      {chq.amountBdt}
                    </td>
                    <td className="px-3 py-2.5">
                      {pdcBadge(chq.status, locale)}
                      {chq.bounceReason ? (
                        <span className="mt-1 block text-[11px] text-rose-600">{chq.bounceReason}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {canPost && (chq.status === 'IN_HAND' || chq.status === 'ISSUED_PENDING' || chq.status === 'DEPOSITED_IN_CLEARING') ? (
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {(chq.status === 'IN_HAND' || chq.status === 'ISSUED_PENDING') && (
                            <button
                              type="button"
                              onClick={() => void handleDeposit(chq)}
                              disabled={busy}
                              className="ql-btn ql-btn-secondary min-h-8 px-2.5 text-[11px]"
                            >
                              <Send size={12} /> {L('Deposit', 'জমা')}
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
                            className="ql-btn ql-btn-primary min-h-8 px-2.5 text-[11px]"
                          >
                            <CheckCircle2 size={12} /> {L('Clear', 'ক্লিয়ার')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActionTargetId(chq.id);
                              setActionMode('BOUNCE');
                              setActionDate(today);
                            }}
                            disabled={busy}
                            className="ql-btn ql-btn-secondary min-h-8 px-2.5 text-[11px] text-rose-600"
                          >
                            <ShieldAlert size={12} /> {L('Bounce', 'বাউন্স')}
                          </button>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-ink-400">
                          <FileCheck2 size={12} /> {humanizeEnumLabel(chq.status, locale)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
export default PdcChequesPanel;
