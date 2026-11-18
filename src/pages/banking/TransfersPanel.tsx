import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Loader2, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import type { BankAccount } from '../../setup/api';
import type { BankTransfer } from '../../banking/api';
import { bankingApi } from '../../banking/api';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { SpreadsheetGrid } from '../../components/ui/SpreadsheetGrid';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { normalizeNumericPaste } from '../../core/automation/entryAutomation';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice } from '../setup/setupUi';
import { formatDate, newKey, statusChip, todayIso } from './bankingUi';

export function TransfersPanel({
  companyId,
  banks,
  canPost,
  canReverse,
  refreshKey,
  onChanged,
}: {
  companyId: string;
  banks: BankAccount[];
  canPost: boolean;
  canReverse: boolean;
  refreshKey: number;
  onChanged: () => void;
}) {
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [transfers, setTransfers] = useState<BankTransfer[]>([]);
  const [fromBankAccountId, setFromBankAccountId] = useState('');
  const [toBankAccountId, setToBankAccountId] = useState('');
  const [transferDate, setTransferDate] = useState(todayIso());
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [narration, setNarration] = useState('');
  const [reversalReason, setReversalReason] = useState('');
  const [reversalDate, setReversalDate] = useState(todayIso());
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [confirmReverseTarget, setConfirmReverseTarget] = useState<BankTransfer | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeBanks = useMemo(() => banks.filter((bank) => bank.status === 'ACTIVE'), [banks]);

  useEffect(() => {
    if (!fromBankAccountId && activeBanks[0]) setFromBankAccountId(activeBanks[0].id);
    if (!toBankAccountId && activeBanks[1]) setToBankAccountId(activeBanks[1].id);
  }, [activeBanks, fromBankAccountId, toBankAccountId]);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await bankingApi.transfers(companyId, { limit: 100 });
      setTransfers(response.entries);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const requestCreate = (): void => {
    if (!fromBankAccountId || !toBankAccountId || fromBankAccountId === toBankAccountId) {
      setError(L('Choose two different bank, MFS or cash accounts.', 'দুটি ভিন্ন ব্যাংক, এমএফএস বা নগদ হিসাব নির্বাচন করুন।'));
      return;
    }
    if (!amount || !reference.trim()) {
      setError(L('Enter the amount and a transfer reference.', 'পরিমাণ এবং স্থানান্তর রেফারেন্স লিখুন।'));
      return;
    }
    setError(null);
    setConfirmCreateOpen(true);
  };

  const confirmCreate = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await bankingApi.createTransfer(
        companyId,
        {
          fromBankAccountId,
          toBankAccountId,
          transferDate,
          amount,
          reference: reference.trim(),
          narration: narration.trim() || null,
        },
        newKey('bank-transfer'),
      );
      setConfirmCreateOpen(false);
      setNotice(
        L(
          `Transfer ${response.transfer.transferNumber} posted as journal ${response.transfer.journalNumber ?? ''}.`,
          `স্থানান্তর ${response.transfer.transferNumber} জার্নাল ${response.transfer.journalNumber ?? ''} হিসেবে পোস্ট হয়েছে।`,
        ),
      );
      setAmount('');
      setReference('');
      setNarration('');
      await load();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const requestReverse = (transfer: BankTransfer): void => {
    if (reversalReason.trim().length < 3) {
      setError(L('Enter a reversal reason of at least 3 characters.', 'অন্তত ৩ অক্ষরের রিভার্সাল কারণ লিখুন।'));
      return;
    }
    setError(null);
    setConfirmReverseTarget(transfer);
  };

  const confirmReverse = async (): Promise<void> => {
    if (!confirmReverseTarget) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await bankingApi.reverseTransfer(
        companyId,
        confirmReverseTarget.id,
        reversalDate,
        reversalReason.trim(),
      );
      setConfirmReverseTarget(null);
      setNotice(
        L(
          `Transfer ${response.transfer.transferNumber} reversed by journal ${response.transfer.reversalJournalNumber ?? ''}.`,
          `স্থানান্তর ${response.transfer.transferNumber} জার্নাল ${response.transfer.reversalJournalNumber ?? ''} দ্বারা রিভার্স হয়েছে।`,
        ),
      );
      setReversingId(null);
      setReversalReason('');
      await load();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="ql-apple-card ql-card-pad">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-semibold text-ql-ink">
              {L('Transfer between accounts', 'হিসাবগুলোর মধ্যে স্থানান্তর')}
            </h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'Each transfer posts a balanced journal entry—debiting the destination account and crediting the source account—with duplicate-submission protection and a full record. Need to fix an entry? Use a linked reversal.',
                'প্রতিটি স্থানান্তর একটি সুষম জার্নাল এন্ট্রি পোস্ট করে—গন্তব্য হিসাব ডেবিট এবং উৎস হিসাব ক্রেডিট করে—যেখানে ডুপ্লিকেট সুরক্ষা ও পূর্ণ অডিট রেকর্ড থাকে। ভুল হলে সংযুক্ত রিভার্সাল ব্যবহার করুন।',
              )}
            </p>
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
            {loading ? <Loader2 size={15} aria-hidden="true" className="animate-spin" /> : <RefreshCw size={15} aria-hidden="true" />}{' '}
            {L('Refresh', 'রিফ্রেশ')}
          </button>
        </div>
        {error ? <div className="mt-4"><ErrorBanner message={error} /></div> : null}
        {notice ? <div className="mt-4"><Notice message={notice} tone="success" /></div> : null}
        <SpreadsheetGrid
          locale={locale}
          className="mt-4"
          pasteHint={L('Press Enter in Narration or click Post transfer to record immediately', 'বিবরণের ঘরে Enter চাপুন বা স্থানান্তর পোস্ট করুন')}
          toolbarRight={
            <button type="button" onClick={requestCreate} disabled={busy || !canPost} className="ql-btn ql-btn-primary ql-btn-sm">
              {busy ? <Loader2 size={14} aria-hidden="true" className="animate-spin" /> : <Plus size={14} aria-hidden="true" />}{' '}
              {L('Post transfer', 'স্থানান্তর পোস্ট করুন')}
            </button>
          }
        >
          <table className="ql-sheet w-full min-w-[960px]">
            <thead>
              <tr>
                <th className="w-52">{L('From account', 'উৎস হিসাব')} *</th>
                <th className="w-52">{L('To account', 'গন্তব্য হিসাব')} *</th>
                <th className="w-32">{L('Date', 'তারিখ')} *</th>
                <th className="w-32 text-right">{L('Amount (BDT)', 'পরিমাণ (টাকা)')} *</th>
                <th className="w-40">{L('Reference', 'রেফারেন্স')} *</th>
                <th className="min-w-[180px]">{L('Narration', 'বিবরণ')}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <select className="ql-sheet-select" value={fromBankAccountId} onChange={(event) => setFromBankAccountId(event.target.value)}>
                    <option value="">{L('Choose account', 'হিসাব নির্বাচন করুন')}</option>
                    {activeBanks.map((bank) => (
                      <option key={bank.id} value={bank.id}>{bank.name} · {humanizeEnumLabel(bank.kind, locale)}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <select className="ql-sheet-select" value={toBankAccountId} onChange={(event) => setToBankAccountId(event.target.value)}>
                    <option value="">{L('Choose account', 'হিসাব নির্বাচন করুন')}</option>
                    {activeBanks.map((bank) => (
                      <option key={bank.id} value={bank.id}>{bank.name} · {humanizeEnumLabel(bank.kind, locale)}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <input className="ql-sheet-input ql-num" type="date" value={transferDate} onChange={(event) => setTransferDate(event.target.value)} />
                </td>
                <td>
                  <input
                    className="ql-sheet-input ql-num text-right"
                    value={amount}
                    placeholder="0.00"
                    onChange={(event) => setAmount(normalizeNumericPaste(event.target.value))}
                    inputMode="decimal"
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input"
                    value={reference}
                    placeholder="TXN-001"
                    onChange={(event) => setReference(event.target.value)}
                    maxLength={200}
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input"
                    value={narration}
                    placeholder={L('Internal cash sweep…', 'অভ্যন্তরীণ স্থানান্তর…')}
                    onChange={(event) => setNarration(event.target.value)}
                    maxLength={500}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !busy && canPost) {
                        e.preventDefault();
                        requestCreate();
                      }
                    }}
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </SpreadsheetGrid>
        {!canPost ? (
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L('Your role cannot post transfers.', 'আপনার ভূমিকার স্থানান্তর পোস্ট করার অনুমতি নেই।')}
          </p>
        ) : null}
      </section>

      <section className="ql-apple-card overflow-hidden">
        <div className="ql-card-header">
          <div>
            <h2 className="flex items-center gap-2 text-[18px] font-semibold text-ql-ink">
              <ArrowRightLeft size={16} aria-hidden="true" className="text-ql-ink-muted" />
              {L('Posted and reversed transfers', 'পোস্টকৃত ও রিভার্সকৃত স্থানান্তর')}
            </h2>
          </div>
          <span className="ql-badge ql-badge-neutral ql-num">{transfers.length} {L('transfer(s)', 'টি স্থানান্তর')}</span>
        </div>
        {transfers.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-ql-ink-muted">
            {L('No bank transfer has been posted.', 'এখনো কোনো ব্যাংক স্থানান্তর পোস্ট করা হয়নি।')}
          </p>
        ) : (
          <DataTableContainer>
            <table className="ql-table w-full min-w-[980px] text-left text-xs">
              <caption className="sr-only">{L('Bank transfer register', 'ব্যাংক স্থানান্তর তালিকা')}</caption>
              <thead>
                <tr>
                  <th scope="col">{L('Transfer', 'স্থানান্তর')}</th>
                  <th scope="col">{L('From → to', 'উৎস → গন্তব্য')}</th>
                  <th scope="col">{L('Date', 'তারিখ')}</th>
                  <th scope="col" className="text-right">{L('Amount', 'পরিমাণ')}</th>
                  <th scope="col">{L('Journal', 'জার্নাল')}</th>
                  <th scope="col">{L('Status', 'অবস্থা')}</th>
                  <th scope="col" className="text-right">{L('Action', 'পদক্ষেপ')}</th>
                </tr>
              </thead>
              <tbody>
                {transfers.map((transfer) => (
                  <tr key={transfer.id} className={transfer.status === 'REVERSED' ? 'bg-ql-surface-muted/30 text-ql-ink-muted' : ''}>
                    <td>
                      <span className="ql-num font-semibold text-ql-ink">{transfer.transferNumber}</span>
                      <span className="mt-0.5 block text-ql-ink-muted">{transfer.reference}</span>
                    </td>
                    <td>
                      {transfer.fromBankAccountName} → {transfer.toBankAccountName}
                    </td>
                    <td className="ql-num">{formatDate(transfer.transferDate)}</td>
                    <td className="ql-num text-right font-semibold text-ql-ink">{money(BigInt(transfer.amountPoisha))}</td>
                    <td>
                      <span className="ql-num">{transfer.journalNumber ?? transfer.journalId.slice(0, 8)}</span>
                      {transfer.reversalJournalNumber ? (
                        <span className="mt-0.5 block text-ql-danger">
                          {L('reversed by', 'রিভার্স করেছে')} <span className="ql-num">{transfer.reversalJournalNumber}</span>
                        </span>
                      ) : null}
                    </td>
                    <td>{statusChip(transfer.status, locale)}</td>
                    <td className="text-right">
                      {transfer.status === 'POSTED' && canReverse ? (
                        reversingId === transfer.id ? (
                          <div className="ml-auto grid max-w-[260px] gap-2 text-left">
                            <input
                              className={`${INPUT_CLASS} ql-num`}
                              type="date"
                              aria-label={L('Reversal date', 'রিভার্সালের তারিখ')}
                              value={reversalDate}
                              onChange={(event) => setReversalDate(event.target.value)}
                            />
                            <input
                              className={INPUT_CLASS}
                              aria-label={L('Reversal reason', 'রিভার্সালের কারণ')}
                              value={reversalReason}
                              onChange={(event) => setReversalReason(event.target.value)}
                              placeholder={L('Reversal reason', 'রিভার্সালের কারণ')}
                              maxLength={500}
                            />
                            <div className="flex gap-2">
                              <button type="button" onClick={() => requestReverse(transfer)} disabled={busy} className="ql-btn ql-btn-primary min-h-9 flex-1 text-xs">
                                <RotateCcw size={13} aria-hidden="true" /> {L('Reverse', 'রিভার্স')}
                              </button>
                              <button type="button" onClick={() => setReversingId(null)} className="ql-btn ql-btn-secondary min-h-9 text-xs">
                                {L('Cancel', 'বাতিল')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button type="button" onClick={() => setReversingId(transfer.id)} className="ql-btn ql-btn-secondary min-h-9 text-xs">
                            <RotateCcw size={13} aria-hidden="true" /> {L('Reverse', 'রিভার্স')}
                          </button>
                        )
                      ) : (
                        <span className="text-ql-ink-muted">
                          {transfer.status === 'REVERSED' ? L('Reversed', 'রিভার্সকৃত') : L('Read-only', 'কেবল পঠনযোগ্য')}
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

      <ConfirmDialog
        open={confirmCreateOpen}
        onClose={() => setConfirmCreateOpen(false)}
        onConfirm={() => void confirmCreate()}
        locale={locale}
        loading={busy}
        tone="brand"
        title={L('Post bank transfer?', 'ব্যাংক স্থানান্তর পোস্ট করবেন?')}
        description={L(
          `Post the bank transfer of ${amount} BDT? One balanced journal will move the funds between the two GL accounts. The transfer is audited and can only be corrected by a linked reversal.`,
          `${amount} টাকার ব্যাংক স্থানান্তর পোস্ট করবেন? দুটি জিএল হিসাবের মধ্যে তহবিল স্থানান্তরের জন্য একটি সুষম জার্নাল তৈরি হবে। পরবর্তীতে সংশোধনের জন্য কেবল সংযুক্ত রিভার্সাল ব্যবহার করা যাবে।`,
        )}
        confirmLabel={L('Post transfer', 'পোস্ট করুন')}
      />

      <ConfirmDialog
        open={Boolean(confirmReverseTarget)}
        onClose={() => setConfirmReverseTarget(null)}
        onConfirm={() => void confirmReverse()}
        locale={locale}
        loading={busy}
        tone="danger"
        title={L('Reverse bank transfer?', 'ব্যাংক স্থানান্তর রিভার্স করবেন?')}
        description={
          confirmReverseTarget
            ? L(
                `Reverse transfer ${confirmReverseTarget.transferNumber}? A linked reversing journal will be posted while keeping the original transfer and journal clearly recorded in history. Transfers can be reversed only once.`,
                `স্থানান্তর ${confirmReverseTarget.transferNumber} রিভার্স করবেন? মূল স্থানান্তর ও জার্নাল ইতিহাসে রেখে একটি সংযুক্ত রিভার্সিং জার্নাল পোস্ট করা হবে।`,
              )
            : undefined
        }
        confirmLabel={L('Reverse transfer', 'রিভার্স করুন')}
      />
    </div>
  );
}
