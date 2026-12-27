import { Banknote, CheckCircle2, FileClock, Landmark } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { type BankAccount } from '../../setup/api';
import type { TreasuryChallan, TreasuryLiability, TreasuryLiabilityStatus, TreasuryTaxType } from '../../treasury/api';
import { treasuryApi } from '../../treasury/api';
import { newKey, todayIso } from '../purchases/purchasesUi';
import { INPUT_CLASS, Notice, apiErrorMessage } from '../setup/setupUi';
import { PendingLiabilityRegister } from './PendingLiabilityRegister';
import { TreasurySection, taxLabel } from './treasuryUi';

export function PendingChallansPanel({
  companyId,
  banks,
  canPost,
  canView,
  busy,
  onBusy,
  onError,
  onNotice,
  onOpenSummary,
  onDeposited,
}: {
  companyId: string;
  banks: BankAccount[];
  canPost: boolean;
  canView: boolean;
  busy: boolean;
  onBusy: (value: boolean) => void;
  onError: (value: string | null) => void;
  onNotice: (value: string | null) => void;
  onOpenSummary: () => void;
  onDeposited: (challan: TreasuryChallan) => void;
}) {
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [entries, setEntries] = useState<TreasuryLiability[]>([]);
  const [status, setStatus] = useState<TreasuryLiabilityStatus | ''>('PENDING');
  const [taxType, setTaxType] = useState<TreasuryTaxType | ''>('');
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [depositDate, setDepositDate] = useState(todayIso());
  const [bankAccountId, setBankAccountId] = useState('');
  const [bankBranch, setBankBranch] = useState('');
  const [depositReference, setDepositReference] = useState('');
  const [evidenceReference, setEvidenceReference] = useState('');

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    onError(null);
    try {
      const response = await treasuryApi.liabilities(companyId, {
        ...(status ? { status } : {}),
        ...(taxType ? { taxType } : {}),
        limit: 500,
      });
      setEntries(response.entries);
      setCodes((current) => {
        const next = { ...current };
        for (const entry of response.entries) {
          if (!next[entry.id]) next[entry.id] = entry.economicCode ?? '';
        }
        return next;
      });
      setSelectedIds((current) => current.filter((id) => response.entries.some((entry) => entry.id === id)));
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, status, taxType, onError]);

  useEffect(() => {
    if (canView) void load();
  }, [load, canView]);

  useEffect(() => {
    if (!bankAccountId && banks[0]) setBankAccountId(banks[0].id);
  }, [banks, bankAccountId]);

  const selected = useMemo(
    () => entries.filter((entry) => selectedIds.includes(entry.id) && entry.status === 'PENDING'),
    [entries, selectedIds],
  );
  const total = selected.reduce((sum, entry) => sum + BigInt(entry.amountPoisha), 0n);

  const toggle = (id: string) => {
    setSelectedIds((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
  };

  const deposit = async () => {
    onError(null);
    onNotice(null);
    if (selected.length === 0) {
      onError(L('Select at least one pending liability.', 'কমপক্ষে একটি অপেক্ষমাণ দায় নির্বাচন করুন।'));
      return;
    }
    const missing = selected.find((entry) => !(codes[entry.id] ?? '').trim());
    if (missing) {
      onError(
        L(
          `Enter a Treasury economic code for ${missing.partyNameEn} (${taxLabel(missing.taxType, locale)}).`,
          `${missing.partyNameEn} (${taxLabel(missing.taxType, locale)}) এর জন্য ট্রেজারি অর্থনৈতিক কোড দিন।`,
        ),
      );
      return;
    }
    if (!bankAccountId || !bankBranch.trim() || !depositReference.trim() || !evidenceReference.trim()) {
      onError(
        L(
          'Choose a bank account and enter the branch, deposit reference and evidence reference.',
          'ব্যাংক হিসাব নির্বাচন করুন এবং শাখা, জমা রেফারেন্স ও প্রমাণ রেফারেন্স লিখুন।',
        ),
      );
      return;
    }
    onBusy(true);
    try {
      const response = await treasuryApi.postChallan(
        companyId,
        {
          depositDate,
          bankAccountId,
          bankBranch: bankBranch.trim(),
          depositReference: depositReference.trim(),
          evidenceReference: evidenceReference.trim(),
          items: selected.map((entry) => ({
            liabilityId: entry.id,
            economicCode: (codes[entry.id] ?? '').trim(),
          })),
        },
        newKey('treasury-challan'),
      );
      setSelectedIds([]);
      setDepositReference('');
      setEvidenceReference('');
      await load();
      onDeposited(response.challan);
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      onBusy(false);
    }
  };

  const preIssueMushak66 = async (entry: TreasuryLiability) => {
    onError(null);
    onNotice(null);
    onBusy(true);
    try {
      const response = await treasuryApi.issueSupplierCertificate(companyId, entry.id, {
        certificateDate: todayIso(),
        evidenceReference: `Pre-challan Mushak 6.6 for ${entry.partyNameEn}`,
      });
      await load();
      onNotice(
        L(
          `Pre-issued supplier Mushak 6.6 certificate ${response.certificate.certificateNumber} for ${entry.partyNameEn}. It will automatically link when the treasury challan is deposited.`,
          `${entry.partyNameEn}-এর জন্য প্রাক-ইস্যুকৃত সরবরাহকারী মূসক ৬.৬ সনদ ${response.certificate.certificateNumber} তৈরি হয়েছে। ট্রেজারি চালান জমা হলে এটি স্বয়ংক্রিয়ভাবে যুক্ত হবে।`,
        ),
      );
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      onBusy(false);
    }
  };

  if (!canView) {
    return (
      <Notice
        message={L(
          'You do not have permission to view the treasury liability register.',
          'ট্রেজারি দায় রেজিস্টার দেখার অনুমতি আপনার নেই।',
        )}
        tone="warning"
      />
    );
  }

  let pendingTotalPoisha = 0n;
  let pendingRowCount = 0;
  let depositedTotalPoisha = 0n;
  for (const item of entries) {
    const amt = BigInt(item.amountPoisha);
    if (item.status === 'PENDING') {
      pendingTotalPoisha += amt;
      pendingRowCount += 1;
    } else if (item.status === 'DEPOSITED') {
      depositedTotalPoisha += amt;
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <article className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">
                {L('Pending Treasury Tax', 'অপেক্ষমাণ ট্রেজারি কর')}
              </p>
              <p className="ql-num mt-1.5 text-[21px] font-semibold tracking-tight text-ql-warning">
                {money(pendingTotalPoisha)}
              </p>
            </div>
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-warning-soft text-ql-warning"
              aria-hidden="true"
            >
              <FileClock size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L(`${pendingRowCount} unsettled withholding item(s)`, `${pendingRowCount}টি অজমাকৃত উৎসে কর আইটেম`)}
          </p>
        </article>
        <article className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">
                {L('Selected for TR-6', 'টিআর-৬ এর জন্য নির্বাচিত')}
              </p>
              <p className="ql-num mt-1.5 text-[21px] font-semibold tracking-tight text-ql-accent">{money(total)}</p>
            </div>
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent"
              aria-hidden="true"
            >
              <Landmark size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L(`${selected.length} item(s) batched`, `${selected.length}টি আইটেম বাছাইকৃত`)}
          </p>
        </article>
        <article className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">{L('Deposited in view', 'জমাকৃত পরিমাণ')}</p>
              <p className="ql-num mt-1.5 text-[21px] font-semibold tracking-tight text-ql-success-ink">
                {money(depositedTotalPoisha)}
              </p>
            </div>
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent"
              aria-hidden="true"
            >
              <CheckCircle2 size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L('Cleared against posted challans', 'পোস্টকৃত চালানে নিষ্পত্তি')}
          </p>
        </article>
        <article className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">{L('Register records', 'মোট রেকর্ড')}</p>
              <p className="ql-num mt-1.5 text-[21px] font-semibold tracking-tight text-ql-ink">{entries.length}</p>
            </div>
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand"
              aria-hidden="true"
            >
              <Banknote size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L('Filtered VDS / TDS / RC rows', 'ফিল্টারকৃত ভিডিএস / টিডিএস সারি')}
          </p>
        </article>
      </div>

      <PendingLiabilityRegister
        L={L}
        busy={busy}
        canPost={canPost}
        codes={codes}
        entries={entries}
        load={load}
        loading={loading}
        locale={locale}
        money={money}
        onOpenSummary={onOpenSummary}
        preIssueMushak66={preIssueMushak66}
        selectedIds={selectedIds}
        setCodes={setCodes}
        setStatus={setStatus}
        setTaxType={setTaxType}
        status={status}
        taxType={taxType}
        toggle={toggle}
      />

      {canPost ? (
        <TreasurySection
          title={L('Prepare treasury challan deposit', 'ট্রেজারি চালান জমা প্রস্তুত করুন')}
          subtitle={L(
            'Select pending liabilities with Economic Codes to record an A-Challan deposit',
            'এ-চালান জমা রেকর্ড করতে অর্থনৈতিক কোডসহ অপেক্ষমাণ দায় নির্বাচন করুন',
          )}
        >
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                {L('Deposit date', 'জমার তারিখ')}
              </span>
              <input
                type="date"
                className={INPUT_CLASS}
                value={depositDate}
                onChange={(event) => setDepositDate(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                {L('Bank or cash account', 'ব্যাংক বা নগদ হিসাব')}
              </span>
              <select
                className={INPUT_CLASS}
                value={bankAccountId}
                onChange={(event) => setBankAccountId(event.target.value)}
              >
                <option value="">{L('Choose account', 'হিসাব নির্বাচন করুন')}</option>
                {banks.map((bank) => (
                  <option key={bank.id} value={bank.id}>
                    {bank.name} · {humanizeEnumLabel(bank.kind, locale)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                {L('Bank branch', 'ব্যাংক শাখা')}
              </span>
              <input
                className={INPUT_CLASS}
                value={bankBranch}
                maxLength={200}
                onChange={(event) => setBankBranch(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                {L('Deposit reference', 'জমার রেফারেন্স')}
              </span>
              <input
                className={INPUT_CLASS}
                value={depositReference}
                maxLength={200}
                onChange={(event) => setDepositReference(event.target.value)}
                placeholder={L('Bank slip / A-Challan reference', 'ব্যাংক স্লিপ / এ-চালান রেফারেন্স')}
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                {L('Evidence reference', 'প্রমাণ রেফারেন্স')}
              </span>
              <input
                className={INPUT_CLASS}
                value={evidenceReference}
                maxLength={500}
                onChange={(event) => setEvidenceReference(event.target.value)}
                placeholder={L('Evidence file / acknowledgement reference', 'প্রমাণ ফাইল / স্বীকৃতি রেফারেন্স')}
              />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-ql-ink-muted">
              {L(`${selected.length} selected`, `${selected.length}টি নির্বাচিত`)} · {L('Total', 'মোট')}{' '}
              <span className="ql-num font-semibold text-ql-ink">{money(total)}</span>
            </p>
            <button
              type="button"
              className="ql-btn ql-btn-primary min-h-11 text-[13px]"
              disabled={busy || selected.length === 0}
              onClick={() => void deposit()}
            >
              <Banknote size={15} aria-hidden="true" />{' '}
              {busy ? L('Posting…', 'পোস্ট হচ্ছে…') : L('Post treasury challan', 'ট্রেজারি চালান পোস্ট করুন')}
            </button>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-ql-ink-muted">
            {L(
              'Posting clears the selected withholding control balances against the bank account, marks the items as Deposited, and prepares corresponding Mushak 6.6 / TDS certificates.',
              'পোস্ট করলে নির্বাচিত উৎসে কর দায় ব্যাংক হিসাবের বিপরীতে সমন্বয় হয়, আইটেমগুলো জমাকৃত হিসেবে চিহ্নিত হয় এবং সংশ্লিষ্ট মূসক ৬.৬ / টিডিএস সনদ প্রস্তুত হয়।',
            )}
          </p>
        </TreasurySection>
      ) : null}
    </div>
  );
}
