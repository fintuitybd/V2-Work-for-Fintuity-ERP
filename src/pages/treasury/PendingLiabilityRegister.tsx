import { CalendarRange, FileCheck2, RefreshCw } from 'lucide-react';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import type { TreasuryLiability, TreasuryLiabilityStatus, TreasuryTaxType } from '../../treasury/api';
import { EmptyState, ratePercent } from '../purchases/purchasesUi';
import { INPUT_CLASS } from '../setup/setupUi';
import { TableLoadingSkeleton, TreasurySection, statusChip, taxLabel } from './treasuryUi';

type Props = {
  L: (en: string, bn: string) => string;
  busy: boolean;
  canPost: boolean;
  codes: Record<string, string>;
  entries: TreasuryLiability[];
  load: () => Promise<void>;
  loading: boolean;
  locale: import('../../core/i18n').Locale;
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  onOpenSummary: () => void;
  preIssueMushak66: (entry: TreasuryLiability) => Promise<void>;
  selectedIds: string[];
  setCodes: import('react').Dispatch<import('react').SetStateAction<Record<string, string>>>;
  setStatus: import('react').Dispatch<import('react').SetStateAction<'' | TreasuryLiabilityStatus>>;
  setTaxType: import('react').Dispatch<import('react').SetStateAction<'' | TreasuryTaxType>>;
  status: '' | TreasuryLiabilityStatus;
  taxType: '' | TreasuryTaxType;
  toggle: (id: string) => void;
};

export function PendingLiabilityRegister({
  L,
  busy,
  canPost,
  codes,
  entries,
  load,
  loading,
  locale,
  money,
  onOpenSummary,
  preIssueMushak66,
  selectedIds,
  setCodes,
  setStatus,
  setTaxType,
  status,
  taxType,
  toggle,
}: Props) {
  return (
    <>
      <TreasurySection
        title={L('Pending withholding liabilities', 'অপেক্ষমাণ উৎসে কর দায়')}
        subtitle={L(
          'From posted supplier payments and reverse-charge bills',
          'পোস্টকৃত সরবরাহকারী পরিশোধ ও রিভার্স-চার্জ বিল থেকে',
        )}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={onOpenSummary}>
              <CalendarRange size={15} aria-hidden="true" /> {L('Monthly & Quarterly CSV', 'মাসিক ও ত্রৈমাসিক সিএসভি')}
            </button>
            <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void load()}>
              <RefreshCw size={15} aria-hidden="true" /> {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        }
      >
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Status', 'অবস্থা')}</span>
            <select
              className={INPUT_CLASS}
              value={status}
              onChange={(event) => setStatus(event.target.value as typeof status)}
            >
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="PENDING">{humanizeEnumLabel('PENDING', locale)}</option>
              <option value="DEPOSITED">{humanizeEnumLabel('DEPOSITED', locale)}</option>
              <option value="REVERSED">{humanizeEnumLabel('REVERSED', locale)}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Tax type', 'করের ধরন')}</span>
            <select
              className={INPUT_CLASS}
              value={taxType}
              onChange={(event) => setTaxType(event.target.value as typeof taxType)}
            >
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="VDS">{taxLabel('VDS', locale)}</option>
              <option value="TDS">{taxLabel('TDS', locale)}</option>
              <option value="REVERSE_CHARGE">{taxLabel('REVERSE_CHARGE', locale)}</option>
            </select>
          </label>
          <div className="flex items-end">
            <p className="text-[12px] text-ql-ink-muted">
              {L(`${entries.length} liabilities in this view.`, `এই তালিকায় ${entries.length}টি দায় রয়েছে।`)}
            </p>
          </div>
        </div>

        <div className="mt-4">
          {loading && entries.length === 0 ? (
            <TableLoadingSkeleton rows={4} />
          ) : entries.length === 0 ? (
            <EmptyState
              title={L('No withholding liabilities', 'কোনো উৎসে কর দায় নেই')}
              hint={L(
                'Liabilities appear automatically after supplier payments with VDS/TDS or reverse-charge bills are posted.',
                'ভিডিএস/টিডিএসসহ সরবরাহকারী পরিশোধ বা রিভার্স-চার্জ বিল পোস্ট হলে দায় স্বয়ংক্রিয়ভাবে এখানে দেখা যাবে।',
              )}
            />
          ) : (
            <DataTableContainer>
              <table className="ql-table min-w-[1180px]">
                <caption className="sr-only">{L('Pending withholding liabilities', 'অপেক্ষমাণ উৎসে কর দায়')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{L('Select', 'নির্বাচন')}</th>
                    <th scope="col">{L('Tax', 'কর')}</th>
                    <th scope="col">{L('Period', 'সময়কাল')}</th>
                    <th scope="col">{L('Party', 'পক্ষ')}</th>
                    <th scope="col">{L('Source', 'উৎস')}</th>
                    <th scope="col" className="text-right">
                      {L('Base', 'ভিত্তি')}
                    </th>
                    <th scope="col" className="text-right">
                      {L('Rate', 'হার')}
                    </th>
                    <th scope="col" className="text-right">
                      {L('Amount', 'পরিমাণ')}
                    </th>
                    <th scope="col">{L('Economic code', 'অর্থনৈতিক কোড')}</th>
                    <th scope="col">{L('Status', 'অবস্থা')}</th>
                    <th scope="col" className="text-right">
                      {L('Mushak 6.6', 'মূসক ৬.৬')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => {
                    const selectable = entry.status === 'PENDING';
                    return (
                      <tr key={entry.id}>
                        <td>
                          <input
                            type="checkbox"
                            className="h-5 w-5 accent-ql-brand"
                            aria-label={L(
                              `Select ${taxLabel(entry.taxType, locale)} liability for ${entry.partyNameEn}`,
                              `${entry.partyNameEn}-এর ${taxLabel(entry.taxType, locale)} দায় নির্বাচন করুন`,
                            )}
                            checked={selectedIds.includes(entry.id)}
                            disabled={!selectable || !canPost}
                            onChange={() => toggle(entry.id)}
                          />
                        </td>
                        <td className="font-semibold text-ql-ink">{taxLabel(entry.taxType, locale)}</td>
                        <td className="text-ql-ink-muted">{entry.taxPeriod}</td>
                        <td className="text-ql-ink">
                          {entry.partyNameEn}
                          <span className="block ql-num text-[12px] text-ql-ink-muted">{entry.partyCode}</span>
                        </td>
                        <td className="text-ql-ink-muted">
                          <span className="ql-num">{entry.paymentNumber ?? entry.billNo ?? '—'}</span>
                          {entry.supplierInvoiceNo ? (
                            <span className="block ql-num text-[12px] text-ql-ink-muted">
                              {entry.supplierInvoiceNo}
                            </span>
                          ) : null}
                        </td>
                        <td className="ql-num text-right">
                          {money(BigInt(entry.basePoisha || '0'), { symbol: false })}
                        </td>
                        <td className="ql-num text-right">{ratePercent(entry.rateBps)}</td>
                        <td className="ql-num text-right font-semibold">
                          {money(BigInt(entry.amountPoisha || '0'), { symbol: false })}
                        </td>
                        <td>
                          <input
                            className="ql-input min-h-9 w-[150px] ql-num text-[13px]"
                            value={codes[entry.id] ?? ''}
                            maxLength={32}
                            disabled={!selectable || !canPost}
                            onChange={(event) =>
                              setCodes((current) => ({ ...current, [entry.id]: event.target.value }))
                            }
                            aria-label={L(
                              `Economic code for ${taxLabel(entry.taxType, locale)} liability ${entry.id}`,
                              `${taxLabel(entry.taxType, locale)} দায় ${entry.id}-এর অর্থনৈতিক কোড`,
                            )}
                            placeholder={L('Required', 'প্রয়োজনীয়')}
                          />
                        </td>
                        <td>{statusChip(entry.status, locale)}</td>
                        <td className="text-right">
                          {entry.taxType === 'VDS' && entry.status === 'PENDING' && canPost ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void preIssueMushak66(entry)}
                              className="ql-btn ql-btn-secondary min-h-10 px-3 text-[12px]"
                              aria-label={L(
                                `Pre-issue Mushak 6.6 for ${entry.partyNameEn} before treasury challan deposit`,
                                `ট্রেজারি চালান জমার পূর্বে ${entry.partyNameEn}-এর মূসক ৬.৬ ইস্যু করুন`,
                              )}
                            >
                              <FileCheck2 size={13} aria-hidden="true" /> {L('Pre-issue 6.6', 'প্রাক-ইস্যু ৬.৬')}
                            </button>
                          ) : (
                            <span className="text-[12px] text-ql-ink-muted">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DataTableContainer>
          )}
        </div>
      </TreasurySection>
    </>
  );
}
