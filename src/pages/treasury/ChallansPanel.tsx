import { RefreshCw, RotateCcw, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type { TreasuryChallan } from '../../treasury/api';
import { treasuryApi } from '../../treasury/api';
import { EmptyState, formatDate, oneYearAgoIso, todayIso } from '../purchases/purchasesUi';
import { INPUT_CLASS, apiErrorMessage } from '../setup/setupUi';
import { TableLoadingSkeleton, TreasurySection, statusChip, taxLabel } from './treasuryUi';

export function ChallansPanel({
  companyId,
  canReverse,
  busy,
  onBusy,
  onError,
  onNotice,
}: {
  companyId: string;
  canReverse: boolean;
  busy: boolean;
  onBusy: (value: boolean) => void;
  onError: (value: string | null) => void;
  onNotice: (value: string | null) => void;
}) {
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [entries, setEntries] = useState<TreasuryChallan[]>([]);
  const [status, setStatus] = useState<'POSTED' | 'REVERSED' | ''>('');
  const [from, setFrom] = useState(oneYearAgoIso);
  const [to, setTo] = useState(todayIso());
  const [selected, setSelected] = useState<TreasuryChallan | null>(null);
  const [loading, setLoading] = useState(false);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reverseDate, setReverseDate] = useState(todayIso());
  const [reverseReason, setReverseReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    onError(null);
    try {
      const response = await treasuryApi.challans(companyId, {
        ...(status ? { status } : {}),
        from,
        to,
        limit: 100,
      });
      setEntries(response.entries);
      setSelected((current) => response.entries.find((entry) => entry.id === current?.id) ?? null);
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, status, from, to, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const reverse = async () => {
    if (!selected) return;
    onBusy(true);
    onError(null);
    onNotice(null);
    try {
      const response = await treasuryApi.reverseChallan(companyId, selected.id, reverseDate, reverseReason);
      setSelected(response.challan);
      setReverseOpen(false);
      setReverseReason('');
      await load();
      onNotice(
        L(
          'Treasury challan reversed. Linked liabilities returned to the pending queue and superseded certificates were cancelled.',
          'ট্রেজারি চালান রিভার্স করা হয়েছে। সংশ্লিষ্ট দায় অপেক্ষমাণ তালিকায় ফিরে গেছে এবং পূর্বের সনদ বাতিল হয়েছে।',
        ),
      );
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      onBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <TreasurySection
        title={L('Treasury deposit register', 'ট্রেজারি জমা রেজিস্টার')}
        subtitle={L(
          'Posted A-Challans, bank evidence and linked withholding liabilities',
          'পোস্টকৃত এ-চালান, ব্যাংক প্রমাণ এবং সংশ্লিষ্ট উৎসে কর দায়',
        )}
        action={
          <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" /> {L('Refresh', 'রিফ্রেশ')}
          </button>
        }
      >
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Status', 'অবস্থা')}</span>
            <select
              className={INPUT_CLASS}
              value={status}
              onChange={(event) => setStatus(event.target.value as typeof status)}
            >
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="POSTED">{humanizeEnumLabel('POSTED', locale)}</option>
              <option value="REVERSED">{humanizeEnumLabel('REVERSED', locale)}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('From', 'শুরু')}</span>
            <input type="date" className={INPUT_CLASS} value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('To', 'শেষ')}</span>
            <input type="date" className={INPUT_CLASS} value={to} onChange={(event) => setTo(event.target.value)} />
          </label>
          <div className="flex items-end">
            <p className="text-[12px] text-ql-ink-muted">
              {L(`${entries.length} challans`, `${entries.length}টি চালান`)}
            </p>
          </div>
        </div>

        <div className="mt-4">
          {loading && entries.length === 0 ? (
            <TableLoadingSkeleton rows={4} />
          ) : entries.length === 0 ? (
            <EmptyState
              title={L('No treasury challans', 'কোনো ট্রেজারি চালান নেই')}
              hint={L(
                'A posted deposit appears here with its journal, bank evidence and linked liabilities.',
                'পোস্টকৃত জমার জার্নাল, ব্যাংক প্রমাণ ও সংশ্লিষ্ট দায় এখানে দেখা যাবে।',
              )}
            />
          ) : (
            <DataTableContainer>
              <table className="ql-table min-w-[1050px]">
                <caption className="sr-only">{L('Treasury deposit register', 'ট্রেজারি জমা রেজিস্টার')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{L('Challan', 'চালান')}</th>
                    <th scope="col">{L('Date', 'তারিখ')}</th>
                    <th scope="col">{L('Bank', 'ব্যাংক')}</th>
                    <th scope="col">{L('Reference', 'রেফারেন্স')}</th>
                    <th scope="col" className="text-right">
                      {L('Total', 'মোট')}
                    </th>
                    <th scope="col" className="text-right">
                      {L('Items', 'আইটেম')}
                    </th>
                    <th scope="col">{L('Journal', 'জার্নাল')}</th>
                    <th scope="col">{L('Status', 'অবস্থা')}</th>
                    <th scope="col" className="text-right">
                      {L('Action', 'কার্যক্রম')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr
                      key={entry.id}
                      onClick={() => setSelected(entry)}
                      className={`cursor-pointer transition-colors ${
                        selected?.id === entry.id ? 'bg-ql-accent-soft/30 ring-1 ring-inset ring-ql-accent/40' : ''
                      }`}
                    >
                      <td className="ql-num font-semibold text-ql-ink">{entry.challanNumber}</td>
                      <td className="ql-num text-ql-ink-muted">{formatDate(entry.depositDate)}</td>
                      <td className="text-ql-ink">
                        {entry.bankAccountName}
                        <span className="block text-[12px] text-ql-ink-muted">{entry.bankBranch}</span>
                      </td>
                      <td className="ql-num text-ql-ink-muted">{entry.depositReference}</td>
                      <td className="ql-num text-right font-semibold">{entry.totalBdt}</td>
                      <td className="ql-num text-right">{entry.items.length}</td>
                      <td className="ql-num text-ql-ink-muted">{entry.journalNumber ?? '—'}</td>
                      <td>{statusChip(entry.status, locale)}</td>
                      <td className="text-right">
                        <button
                          type="button"
                          className="ql-btn ql-btn-ghost min-h-9 text-[12px]"
                          onClick={() => setSelected(entry)}
                        >
                          {L('Open', 'খুলুন')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
          )}
        </div>
      </TreasurySection>

      {selected ? (
        <TreasurySection
          title={`${L('Challan', 'চালান')} ${selected.challanNumber}`}
          subtitle={`${formatDate(selected.depositDate)} · ${selected.bankAccountName} · ${selected.bankBranch}`}
          action={statusChip(selected.status, locale)}
        >
          <div className="grid gap-2 text-[13px] sm:grid-cols-4">
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Deposit reference', 'জমার রেফারেন্স')}</p>
              <p className="ql-num mt-1 text-ql-ink">{selected.depositReference}</p>
            </div>
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Evidence', 'প্রমাণ')}</p>
              <p className="mt-1 break-words text-ql-ink">{selected.evidenceReference}</p>
            </div>
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Journal', 'জার্নাল')}</p>
              <p className="ql-num mt-1 text-ql-ink">{selected.journalNumber ?? '—'}</p>
            </div>
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Total', 'মোট')}</p>
              <p className="ql-num mt-1 font-semibold text-ql-ink">{money(BigInt(selected.totalPoisha || '0'))}</p>
            </div>
          </div>
          <div className="mt-4">
            <DataTableContainer>
              <table className="ql-table min-w-[900px]">
                <caption className="sr-only">{L('Linked liabilities in challan', 'চালানে সংযুক্ত দায়সমূহ')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{L('Tax', 'কর')}</th>
                    <th scope="col">{L('Period', 'সময়কাল')}</th>
                    <th scope="col">{L('Party', 'পক্ষ')}</th>
                    <th scope="col">{L('Source', 'উৎস')}</th>
                    <th scope="col">{L('Economic code', 'অর্থনৈতিক কোড')}</th>
                    <th scope="col" className="text-right">
                      {L('Amount', 'পরিমাণ')}
                    </th>
                    <th scope="col">{L('Certificate', 'প্রত্যয়নপত্র')}</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.items.map((item) => (
                    <tr key={item.id}>
                      <td className="font-semibold text-ql-ink">{taxLabel(item.taxType, locale)}</td>
                      <td className="text-ql-ink-muted">{item.taxPeriod}</td>
                      <td className="text-ql-ink">{item.partyNameEn}</td>
                      <td className="ql-num text-ql-ink-muted">{item.paymentNumber ?? item.billNo ?? '—'}</td>
                      <td className="ql-num text-ql-ink">{item.economicCode}</td>
                      <td className="ql-num text-right font-semibold">{item.amountBdt}</td>
                      <td className="ql-num text-ql-ink-muted">
                        {item.certificateNumber ?? L('Not linked', 'সংযুক্ত নয়')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
          </div>

          {canReverse && selected.status === 'POSTED' ? (
            <div className="mt-4 rounded-ql-card border border-ql-warning/35 bg-ql-warning-soft p-3">
              <p className="text-[13px] font-semibold text-ql-ink">
                {L(
                  'Reversing this deposit returns the linked liabilities to Pending Deposit, cancels draft certificates, and records a reversing journal entry.',
                  'এই জমা রিভার্স করলে সংশ্লিষ্ট দায়গুলো জমার অপেক্ষায় ফিরে যাবে, খসড়া সনদ বাতিল হবে এবং একটি বিপরীত জার্নাল যুক্ত হবে।',
                )}
              </p>
              {!reverseOpen ? (
                <button
                  type="button"
                  className="ql-btn ql-btn-secondary mt-3 min-h-11 text-[13px]"
                  onClick={() => setReverseOpen(true)}
                >
                  <RotateCcw size={15} aria-hidden="true" /> {L('Reverse deposit', 'জমা রিভার্স করুন')}
                </button>
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                      {L('Reversal date', 'রিভার্সাল তারিখ')}
                    </span>
                    <input
                      type="date"
                      className={INPUT_CLASS}
                      value={reverseDate}
                      onChange={(event) => setReverseDate(event.target.value)}
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                      {L('Reason', 'কারণ')}
                    </span>
                    <input
                      className={INPUT_CLASS}
                      value={reverseReason}
                      maxLength={500}
                      onChange={(event) => setReverseReason(event.target.value)}
                    />
                  </label>
                  <div className="flex gap-2 sm:col-span-2">
                    <button
                      type="button"
                      className="ql-btn ql-btn-danger min-h-11 text-[13px]"
                      disabled={busy || reverseReason.trim().length < 3}
                      onClick={() => void reverse()}
                    >
                      <XCircle size={15} aria-hidden="true" />{' '}
                      {busy ? L('Reversing…', 'রিভার্স হচ্ছে…') : L('Confirm reversal', 'রিভার্স নিশ্চিত করুন')}
                    </button>
                    <button
                      type="button"
                      className="ql-btn ql-btn-ghost min-h-11 text-[13px]"
                      onClick={() => setReverseOpen(false)}
                    >
                      {L('Cancel', 'বাতিল')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </TreasurySection>
      ) : null}
    </div>
  );
}
