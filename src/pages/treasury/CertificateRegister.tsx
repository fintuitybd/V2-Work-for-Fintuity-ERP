import { Plus, RefreshCw } from 'lucide-react';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import type { TreasuryCertificate, TreasuryCertificateStatus } from '../../treasury/api';
import { EmptyState, formatDate } from '../purchases/purchasesUi';
import { INPUT_CLASS } from '../setup/setupUi';
import { statusChip, TableLoadingSkeleton, taxLabel, TreasurySection } from './treasuryUi';

type Props = {
  L: (en: string, bn: string) => string;
  direction: '' | 'ISSUED' | 'RECEIVED';
  entries: TreasuryCertificate[];
  load: () => Promise<void>;
  loading: boolean;
  locale: import('../../core/i18n').Locale;
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  selected: TreasuryCertificate | null;
  setCustomerModalOpen: import('react').Dispatch<import('react').SetStateAction<boolean>>;
  setDirection: import('react').Dispatch<import('react').SetStateAction<'' | 'ISSUED' | 'RECEIVED'>>;
  setEvidence: import('react').Dispatch<import('react').SetStateAction<string>>;
  setReason: import('react').Dispatch<import('react').SetStateAction<string>>;
  setSelected: import('react').Dispatch<import('react').SetStateAction<TreasuryCertificate | null>>;
  setStatus: import('react').Dispatch<import('react').SetStateAction<'' | TreasuryCertificateStatus>>;
  setType: import('react').Dispatch<import('react').SetStateAction<'' | 'VDS' | 'TDS'>>;
  status: '' | TreasuryCertificateStatus;
  type: '' | 'VDS' | 'TDS';
};

export function CertificateRegister({
  L,
  direction,
  entries,
  load,
  loading,
  locale,
  money,
  selected,
  setCustomerModalOpen,
  setDirection,
  setEvidence,
  setReason,
  setSelected,
  setStatus,
  setType,
  status,
  type,
}: Props) {
  return (
    <>
      <TreasurySection
        title={L('Withholding certificates', 'উৎসে কর প্রত্যয়নপত্র')}
        subtitle={L(
          'Prepared from settled VDS & TDS deposits and customer Note 29 records',
          'জমাকৃত ভিডিএস ও টিডিএস চালান এবং গ্রাহক নোট ২৯ রেকর্ড থেকে প্রস্তুত',
        )}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="ql-btn ql-btn-primary min-h-11 text-[13px]"
              onClick={() => setCustomerModalOpen(true)}
            >
              <Plus size={15} aria-hidden="true" />{' '}
              {L('Record Customer Mushak 6.6 (Note 29)', 'গ্রাহক মূসক ৬.৬ রেকর্ড করুন (নোট ২৯)')}
            </button>
            <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void load()}>
              <RefreshCw size={15} aria-hidden="true" /> {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        }
      >
        <div className="mt-1 grid gap-2 sm:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Status', 'অবস্থা')}</span>
            <select
              className={INPUT_CLASS}
              value={status}
              onChange={(event) => setStatus(event.target.value as typeof status)}
            >
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="DRAFT">{humanizeEnumLabel('DRAFT', locale)}</option>
              <option value="CANCELLED">{humanizeEnumLabel('CANCELLED', locale)}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Type', 'ধরন')}</span>
            <select
              className={INPUT_CLASS}
              value={type}
              onChange={(event) => setType(event.target.value as typeof type)}
            >
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="VDS">{taxLabel('VDS', locale)}</option>
              <option value="TDS">{taxLabel('TDS', locale)}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Direction', 'দিক')}</span>
            <select
              className={INPUT_CLASS}
              value={direction}
              onChange={(event) => setDirection(event.target.value as typeof direction)}
            >
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="ISSUED">{humanizeEnumLabel('ISSUED', locale)}</option>
              <option value="RECEIVED">{humanizeEnumLabel('RECEIVED', locale)}</option>
            </select>
          </label>
          <div className="flex items-end">
            <p className="text-[12px] text-ql-ink-muted">
              {L(`${entries.length} certificates`, `${entries.length}টি প্রত্যয়নপত্র`)}
            </p>
          </div>
        </div>

        <div className="mt-4">
          {loading && entries.length === 0 ? (
            <TableLoadingSkeleton rows={4} />
          ) : entries.length === 0 ? (
            <EmptyState
              title={L('No certificates in this view', 'এই তালিকায় কোনো প্রত্যয়নপত্র নেই')}
              hint={L(
                'Certificates appear when VDS or TDS liabilities are deposited, or when you record a customer Mushak 6.6 deduction under Note 29.',
                'ভিডিএস বা টিডিএস দায় জমা হলে অথবা নোট ২৯ এর অধীনে গ্রাহকের মূসক ৬.৬ সনদ রেকর্ড করলে তা এখানে দেখা যাবে।',
              )}
            />
          ) : (
            <DataTableContainer>
              <table className="ql-table min-w-[1150px]">
                <caption className="sr-only">{L('Withholding certificates', 'উৎসে কর প্রত্যয়নপত্র')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{L('Number', 'নম্বর')}</th>
                    <th scope="col">{L('Type', 'ধরন')}</th>
                    <th scope="col">{L('Direction', 'দিক')}</th>
                    <th scope="col">{L('Party', 'পক্ষ')}</th>
                    <th scope="col">{L('Source', 'উৎস')}</th>
                    <th scope="col">{L('Date', 'তারিখ')}</th>
                    <th scope="col" className="text-right">
                      {L('Base', 'ভিত্তি')}
                    </th>
                    <th scope="col" className="text-right">
                      {L('Tax', 'কর')}
                    </th>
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
                      onClick={() => {
                        setSelected(entry);
                        setReason('');
                        setEvidence('');
                      }}
                      className={`cursor-pointer transition-colors ${
                        selected?.id === entry.id ? 'bg-ql-accent-soft/30 ring-1 ring-inset ring-ql-accent/40' : ''
                      }`}
                    >
                      <td className="ql-num font-semibold text-ql-ink">{entry.certificateNumber}</td>
                      <td className="font-semibold text-ql-ink">{entry.certificateType}</td>
                      <td className="text-ql-ink-muted">{humanizeEnumLabel(entry.direction, locale)}</td>
                      <td className="text-ql-ink">
                        {entry.partyNameEn}
                        <span className="block ql-num text-[12px] text-ql-ink-muted">{entry.partyCode}</span>
                      </td>
                      <td className="text-ql-ink-muted">
                        <span className="ql-num">{entry.originalDocumentNo ?? entry.paymentNumber ?? '—'}</span>
                        {entry.challanNumber ? (
                          <span className="block ql-num text-[12px] text-ql-ink-muted">{entry.challanNumber}</span>
                        ) : null}
                      </td>
                      <td className="ql-num text-ql-ink-muted">{formatDate(entry.certificateDate)}</td>
                      <td className="ql-num text-right">{money(BigInt(entry.basePoisha || '0'), { symbol: false })}</td>
                      <td className="ql-num text-right font-semibold">
                        {money(BigInt(entry.taxPoisha || '0'), { symbol: false })}
                      </td>
                      <td>{statusChip(entry.status, locale)}</td>
                      <td className="text-right">
                        <button
                          type="button"
                          className="ql-btn ql-btn-ghost min-h-9 text-[12px]"
                          onClick={() => {
                            setSelected(entry);
                            setReason('');
                            setEvidence('');
                          }}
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
    </>
  );
}
