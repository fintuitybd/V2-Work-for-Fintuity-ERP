import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CalendarRange,
  CheckCircle2,
  Download,
  FileCheck2,
  FileClock,
  Landmark,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { humanizeEnumLabel, type WorkstationLocale } from '../../components/ui/WorkstationVisuals';
import { setupApi, type BankAccount } from '../../setup/api';
import { masterApi, type Party } from '../../masters/api';
import type {
  TreasuryCertificate,
  TreasuryCertificateStatus,
  TreasuryChallan,
  TreasuryLiability,
  TreasuryLiabilityStatus,
  TreasuryProof,
  TreasuryTaxType,
} from '../../treasury/api';
import { treasuryApi } from '../../treasury/api';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';
import { EmptyState, ProofRow, SectionCard, formatDate, newKey, oneYearAgoIso, ratePercent, todayIso } from '../purchases/purchasesUi';

type TabKey = 'PENDING' | 'SUMMARY' | 'CHALLANS' | 'CERTIFICATES' | 'PROOF';

function statusChip(status: string, locale: WorkstationLocale) {
  const label = humanizeEnumLabel(status, locale);
  if (status === 'PENDING' || status === 'DRAFT') return <span className="ql-badge ql-badge-warn">{label}</span>;
  if (status === 'DEPOSITED' || status === 'POSTED') return <span className="ql-badge ql-badge-success">{label}</span>;
  return <span className="ql-badge ql-badge-danger">{label}</span>;
}

function taxLabel(taxType: TreasuryTaxType | string, locale: WorkstationLocale = 'en-BD'): string {
  if (taxType === 'REVERSE_CHARGE') return humanizeEnumLabel('REVERSE_CHARGE', locale);
  if (taxType === 'VDS') return localized(locale, 'VDS (Source VAT)', 'ভিডিএস (উৎসে মূসক)');
  if (taxType === 'TDS') return localized(locale, 'TDS (Withholding Tax)', 'টিডিএস (উৎসে কর)');
  return humanizeEnumLabel(taxType, locale);
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function resolveLiabilityYearMonth(entry: TreasuryLiability): string {
  const isoMatch = /^(\d{4})-(\d{2})/.exec(entry.taxPeriod.trim());
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;
  const textMatch = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,-]+(\d{4})\b/i.exec(entry.taxPeriod);
  if (textMatch) {
    const m = MONTH_NAME_MAP[textMatch[1].toLowerCase()];
    if (m) return `${textMatch[2]}-${String(m).padStart(2, '0')}`;
  }
  if (/^\d{4}-\d{2}/.test(entry.createdAt)) return entry.createdAt.slice(0, 7);
  return todayIso().slice(0, 7);
}

type BdFiscalQuarterKey = 'Q1' | 'Q2' | 'Q3' | 'Q4';

function resolveBdFiscalQuarter(yearMonth: string): {
  fiscalYear: string;
  quarter: BdFiscalQuarterKey;
  quarterLabelEn: string;
  quarterLabelBn: string;
} {
  const [yStr, mStr] = yearMonth.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || 7;
  if (month >= 7 && month <= 9) {
    return {
      fiscalYear: `${year}-${year + 1}`,
      quarter: 'Q1',
      quarterLabelEn: 'Q1 (Jul–Sep)',
      quarterLabelBn: '১ম ত্রৈমাসিক (জুলাই–সেপ্টেম্বর)',
    };
  }
  if (month >= 10 && month <= 12) {
    return {
      fiscalYear: `${year}-${year + 1}`,
      quarter: 'Q2',
      quarterLabelEn: 'Q2 (Oct–Dec)',
      quarterLabelBn: '২য় ত্রৈমাসিক (অক্টোবর–ডিসেম্বর)',
    };
  }
  if (month >= 1 && month <= 3) {
    return {
      fiscalYear: `${year - 1}-${year}`,
      quarter: 'Q3',
      quarterLabelEn: 'Q3 (Jan–Mar)',
      quarterLabelBn: '৩য় ত্রৈমাসিক (জানুয়ারি–মার্চ)',
    };
  }
  return {
    fiscalYear: `${year - 1}-${year}`,
    quarter: 'Q4',
    quarterLabelEn: 'Q4 (Apr–Jun)',
    quarterLabelBn: '৪র্থ ত্রৈমাসিক (এপ্রিল–জুন)',
  };
}

function csvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const lines = [headers.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export default function TreasuryPage() {
  const auth = useAuth();
  const { locale, experienceMode } = usePreferences();
  const companyId = auth.activeCompany?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [tab, setTab] = useState<TabKey>('PENDING');
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canReverse = auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL');
  const canApprove = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');
  const canView = auth.hasCompanyPermission('VIEW_REPORTS');

  const loadBanks = useCallback(async () => {
    if (!companyId) return;
    try {
      const response = await setupApi.bankAccounts(companyId);
      setBanks(response.bankAccounts.filter((bank) => bank.status === 'ACTIVE'));
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  }, [companyId]);

  useEffect(() => {
    void loadBanks();
  }, [loadBanks]);

  const tabs: Array<{ key: TabKey; en: string; bn: string; icon: typeof Landmark }> = [
    { key: 'PENDING', en: 'Pending liabilities', bn: 'অপেক্ষমাণ দায়', icon: FileClock },
    { key: 'SUMMARY', en: 'Monthly & Quarterly Summary', bn: 'মাসিক ও ত্রৈমাসিক সারসংক্ষেপ', icon: CalendarRange },
    { key: 'CHALLANS', en: 'Deposit register', bn: 'জমা রেজিস্টার', icon: Landmark },
    { key: 'CERTIFICATES', en: 'Certificates', bn: 'প্রত্যয়নপত্র', icon: FileCheck2 },
    { key: 'PROOF', en: 'Reconciliation', bn: 'মিলকরণ', icon: ShieldCheck },
  ];

  if (!companyId) {
    return (
      <section className="ql-card mx-auto mt-6 max-w-3xl p-6">
        <h2 className="text-[22px] font-semibold text-ink-900">{L('No company selected', 'কোনো কোম্পানি নির্বাচিত নেই')}</h2>
        <p className="mt-2 text-[14px] text-ink-500">
          {L('Choose a company before working with treasury challans.', 'ট্রেজারি চালানের কাজ করার আগে একটি কোম্পানি নির্বাচন করুন।')}
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={L('Treasury and withholding', 'ট্রেজারি ও উৎসে কর')}
        title={L('Challans, deposits and certificates', 'চালান, জমা ও প্রত্যয়নপত্র')}
        description={L(
          'Manage VDS, TDS, and reverse-charge liabilities from posted supplier bills and payments, assemble A-Challan batches by Economic Code, and prepare Mushak 6.6 certificates.',
          'পোস্টকৃত সরবরাহকারী বিল ও পরিশোধ থেকে সৃষ্ট ভিডিএস, টিডিএস ও রিভার্স-চার্জ দায় পরিচালনা করুন, অর্থনৈতিক কোড অনুযায়ী এ-চালান ব্যাচ প্রস্তুত করুন এবং মূসক ৬.৬ সনদপত্র তৈরি করুন।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-neutral">
              <ShieldCheck size={13} aria-hidden /> {L('A-Challan & Mushak 6.6 Workspace', 'এ-চালান ও মূসক ৬.৬ কর্মক্ষেত্র')}
            </span>
            <span className="ql-badge ql-badge-success">
              <CheckCircle2 size={13} aria-hidden />{' '}
              {experienceMode === 'guided'
                ? L('Guided Treasury Flow', 'নির্দেশিত ট্রেজারি প্রবাহ')
                : experienceMode === 'cfo'
                  ? L('Executive Cash & Tax View', 'সিএফও নগদ ও কর দৃশ্য')
                  : L('A-Challan Code 1/1141/0010/0311', 'এ-চালান কোড ১/১১৪১/০০১০/০৩১১')}
            </span>
          </>
        }
      />

      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      {/* Apple-Grade Treasury Stage Navigation */}
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => setTab('PENDING')}
          data-active={tab === 'PENDING'}
          className="ql-workflow-step ql-apple-card text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="ql-scenario-chip">
              <FileClock size={12} /> {L('Withholding Queue', 'অজমাকৃত সারি')}
            </span>
          </div>
          <div className="mt-3">
            <p className="text-[14px] font-extrabold tracking-[-0.02em] text-ql-ink">
              {L('Unremitted VDS & TDS', 'অজমাকৃত ভিডিএস ও টিডিএস')}
            </p>
            <p className="mt-0.5 text-[12px] text-ql-ink-muted">
              {L('Assign Economic Codes and post A-Challans', 'অর্থনৈতিক কোড নির্ধারণ ও এ-চালান জমা')}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTab('SUMMARY')}
          data-active={tab === 'SUMMARY'}
          className="ql-workflow-step ql-apple-card text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="ql-scenario-chip">
              <CalendarRange size={12} /> {L('Challan Summary', 'চালান সারসংক্ষেপ')}
            </span>
          </div>
          <div className="mt-3">
            <p className="text-[14px] font-extrabold tracking-[-0.02em] text-ql-ink">
              {L('Monthly & Quarterly CSV', 'মাসিক ও ত্রৈমাসিক সিএসভি')}
            </p>
            <p className="mt-0.5 text-[12px] text-ql-ink-muted">
              {L('Q1–Q4 & Economic Code batching for A-Challan / TR-6', 'এ-চালান / টিআর-৬ ব্যাচিংয়ের জন্য Q1–Q4 সারসংক্ষেপ')}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTab('CHALLANS')}
          data-active={tab === 'CHALLANS'}
          className="ql-workflow-step ql-apple-card text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="ql-scenario-chip">
              <Landmark size={12} /> {L('Treasury Register', 'ট্রেজারি রেজিস্টার')}
            </span>
          </div>
          <div className="mt-3">
            <p className="text-[14px] font-extrabold tracking-[-0.02em] text-ql-ink">
              {L('Deposited Challans', 'জমাকৃত চালানসমূহ')}
            </p>
            <p className="mt-0.5 text-[12px] text-ql-ink-muted">
              {L('Bank slips, deposit journals & linked liabilities', 'ব্যাংক স্লিপ, জমা জার্নাল ও সংশ্লিষ্ট দায়')}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTab('CERTIFICATES')}
          data-active={tab === 'CERTIFICATES'}
          className="ql-workflow-step ql-apple-card text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="ql-scenario-chip">
              <FileCheck2 size={12} /> {L('Mushak 6.6', 'মূসক ৬.৬')}
            </span>
          </div>
          <div className="mt-3">
            <p className="text-[14px] font-extrabold tracking-[-0.02em] text-ql-ink">
              {L('Certificates & Note 29', 'প্রত্যয়নপত্র ও নোট ২৯')}
            </p>
            <p className="mt-0.5 text-[12px] text-ql-ink-muted">
              {L('Sequential 6.6 issuance & customer certificates', 'ধারাবাহিক ৬.৬ ইস্যু ও গ্রাহক সনদ')}
            </p>
          </div>
        </button>
      </div>

      <nav className="ql-tab-bar" aria-label={L('Treasury sections', 'ট্রেজারি বিভাগসমূহ')}>
        {tabs.map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.key;
          return (
            <button
              key={entry.key}
              type="button"
              onClick={() => {
                setTab(entry.key);
                setError(null);
                setNotice(null);
              }}
              aria-current={active ? 'page' : undefined}
              data-active={active}
              className="ql-tab-item"
            >
              <Icon size={15} className={active ? 'text-ql-accent' : 'text-ql-ink-muted'} />
              {L(entry.en, entry.bn)}
            </button>
          );
        })}
      </nav>

      {tab === 'PENDING' ? (
        <PendingChallansPanel
          companyId={companyId}
          banks={banks}
          canPost={canPost}
          canView={canView}
          onBusy={setBusy}
          busy={busy}
          onError={setError}
          onNotice={setNotice}
          onOpenSummary={() => setTab('SUMMARY')}
          onDeposited={(challan) => {
            setTab('CHALLANS');
            setNotice(
              L(
                `Treasury challan ${challan.challanNumber} posted. ${challan.items.length} liabilities marked as Deposited.`,
                `ট্রেজারি চালান ${challan.challanNumber} পোস্ট হয়েছে। ${challan.items.length}টি দায় জমাকৃত হিসেবে চিহ্নিত হয়েছে।`,
              ),
            );
          }}
        />
      ) : null}
      {tab === 'SUMMARY' ? (
        <ChallanSummaryPanel companyId={companyId} canView={canView} onError={setError} />
      ) : null}
      {tab === 'CHALLANS' ? (
        <ChallansPanel
          companyId={companyId}
          canReverse={canReverse}
          onBusy={setBusy}
          busy={busy}
          onError={setError}
          onNotice={setNotice}
        />
      ) : null}
      {tab === 'CERTIFICATES' ? (
        <CertificatesPanel
          companyId={companyId}
          canApprove={canApprove}
          onBusy={setBusy}
          busy={busy}
          onError={setError}
          onNotice={setNotice}
        />
      ) : null}
      {tab === 'PROOF' ? (
        <ProofPanel companyId={companyId} canView={canView} onError={setError} />
      ) : null}
    </div>
  );
}

function PendingChallansPanel({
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
      onError('Select at least one pending liability.');
      return;
    }
    const missing = selected.find((entry) => !(codes[entry.id] ?? '').trim());
    if (missing) {
      onError(`Enter a Treasury economic code for ${missing.partyNameEn} (${taxLabel(missing.taxType)}).`);
      return;
    }
    if (!bankAccountId || !bankBranch.trim() || !depositReference.trim() || !evidenceReference.trim()) {
      onError('Choose a bank account and enter the branch, deposit reference and evidence reference.');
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
        `Pre-issued supplier Mushak 6.6 certificate ${response.certificate.certificateNumber} for ${entry.partyNameEn}. It will automatically link when the treasury challan is deposited.`,
      );
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      onBusy(false);
    }
  };

  if (!canView) {
    return <Notice message={L('You do not have permission to view the treasury liability register.', 'ট্রেজারি দায় রেজিস্টার দেখার অনুমতি আপনার নেই।')} tone="warning" />;
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title={L('Pending withholding liabilities', 'অপেক্ষমাণ উৎসে কর দায়')}
        kicker={L('From posted supplier payments and reverse-charge bills', 'পোস্টকৃত সরবরাহকারী পরিশোধ ও রিভার্স-চার্জ বিল থেকে')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={onOpenSummary}>
              <CalendarRange size={15} /> {L('Monthly & Quarterly CSV', 'মাসিক ও ত্রৈমাসিক সিএসভি')}
            </button>
            <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void load()}>
              <RefreshCw size={15} /> {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        }
      >
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Status', 'অবস্থা')}</span>
            <select className={INPUT_CLASS} value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="PENDING">{humanizeEnumLabel('PENDING', locale)}</option>
              <option value="DEPOSITED">{humanizeEnumLabel('DEPOSITED', locale)}</option>
              <option value="REVERSED">{humanizeEnumLabel('REVERSED', locale)}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Tax type', 'করের ধরন')}</span>
            <select className={INPUT_CLASS} value={taxType} onChange={(event) => setTaxType(event.target.value as typeof taxType)}>
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="VDS">{taxLabel('VDS', locale)}</option>
              <option value="TDS">{taxLabel('TDS', locale)}</option>
              <option value="REVERSE_CHARGE">{taxLabel('REVERSE_CHARGE', locale)}</option>
            </select>
          </label>
          <div className="flex items-end">
            <p className="text-[12px] text-ink-500">
              {loading ? L('Loading…', 'লোড হচ্ছে…') : L(`${entries.length} liabilities in this view.`, `এই তালিকায় ${entries.length}টি দায় রয়েছে।`)}
            </p>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          {entries.length === 0 ? (
            <EmptyState
              title={L('No withholding liabilities', 'কোনো উৎসে কর দায় নেই')}
              hint={L('Liabilities appear automatically after supplier payments with VDS/TDS or reverse-charge bills are posted.', 'ভিডিএস/টিডিএসসহ সরবরাহকারী পরিশোধ বা রিভার্স-চার্জ বিল পোস্ট হলে দায় স্বয়ংক্রিয়ভাবে এখানে দেখা যাবে।')}
            />
          ) : (
            <table className="w-full min-w-[1180px] text-left text-[13px]">
              <thead className="text-[12px] uppercase tracking-[0.08em] text-ink-400">
                <tr>
                  <th className="px-2 py-2">{L('Select', 'নির্বাচন')}</th>
                  <th className="px-2 py-2">{L('Tax', 'কর')}</th>
                  <th className="px-2 py-2">{L('Period', 'সময়কাল')}</th>
                  <th className="px-2 py-2">{L('Party', 'পক্ষ')}</th>
                  <th className="px-2 py-2">{L('Source', 'উৎস')}</th>
                  <th className="px-2 py-2 text-right">{L('Base', 'ভিত্তি')}</th>
                  <th className="px-2 py-2 text-right">{L('Rate', 'হার')}</th>
                  <th className="px-2 py-2 text-right">{L('Amount', 'পরিমাণ')}</th>
                  <th className="px-2 py-2">{L('Economic code', 'অর্থনৈতিক কোড')}</th>
                  <th className="px-2 py-2">{L('Status', 'অবস্থা')}</th>
                  <th className="px-2 py-2 text-right">{L('Mushak 6.6', 'মূসক ৬.৬')}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => {
                  const selectable = entry.status === 'PENDING';
                  return (
                    <tr key={entry.id} className="border-t border-line/70">
                      <td className="px-2 py-2">
                        <input
                          type="checkbox"
                          className="h-5 w-5 accent-brand"
                          aria-label={`Select ${taxLabel(entry.taxType, locale)} liability for ${entry.partyNameEn}`}
                          checked={selectedIds.includes(entry.id)}
                          disabled={!selectable || !canPost}
                          onChange={() => toggle(entry.id)}
                        />
                      </td>
                      <td className="px-2 py-2 font-semibold text-ink-900">{taxLabel(entry.taxType, locale)}</td>
                      <td className="px-2 py-2 text-ink-600">{entry.taxPeriod}</td>
                      <td className="px-2 py-2 text-ink-700">
                        {entry.partyNameEn}
                        <span className="block text-[12px] text-ink-400">{entry.partyCode}</span>
                      </td>
                      <td className="px-2 py-2 text-ink-600">
                        {entry.paymentNumber ?? entry.billNo ?? '—'}
                        {entry.supplierInvoiceNo ? <span className="block text-[12px] text-ink-400">{entry.supplierInvoiceNo}</span> : null}
                      </td>
                      <td className="px-2 py-2 text-right font-mono">{money(BigInt(entry.basePoisha || '0'), { symbol: false })}</td>
                      <td className="px-2 py-2 text-right font-mono">{ratePercent(entry.rateBps)}</td>
                      <td className="px-2 py-2 text-right font-mono font-semibold">{money(BigInt(entry.amountPoisha || '0'), { symbol: false })}</td>
                      <td className="px-2 py-2">
                        <input
                          className="ql-input min-h-9 w-[150px] text-[13px]"
                          value={codes[entry.id] ?? ''}
                          maxLength={32}
                          disabled={!selectable || !canPost}
                          onChange={(event) => setCodes((current) => ({ ...current, [entry.id]: event.target.value }))}
                          aria-label={`Economic code for ${taxLabel(entry.taxType, locale)} liability ${entry.id}`}
                          placeholder={L('Required', 'প্রয়োজনীয়')}
                        />
                      </td>
                      <td className="px-2 py-2">{statusChip(entry.status, locale)}</td>
                      <td className="px-2 py-2 text-right">
                        {entry.taxType === 'VDS' && entry.status === 'PENDING' && canPost ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void preIssueMushak66(entry)}
                            className="ql-btn ql-btn-secondary min-h-8 px-2.5 text-[11px]"
                            title={L('Issue supplier Mushak 6.6 before treasury challan deposit', 'ট্রেজারি চালান জমার পূর্বে সরবরাহকারী মূসক ৬.৬ ইস্যু করুন')}
                          >
                            <FileCheck2 size={12} /> {L('Pre-issue 6.6', 'প্রাক-ইস্যু ৬.৬')}
                          </button>
                        ) : (
                          <span className="text-[11px] text-ink-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </SectionCard>

      {canPost ? (
        <SectionCard
          title={L('Prepare treasury challan deposit', 'ট্রেজারি চালান জমা প্রস্তুত করুন')}
          kicker={L('Select pending liabilities with Economic Codes to record an A-Challan deposit', 'এ-চালান জমা রেকর্ড করতে অর্থনৈতিক কোডসহ অপেক্ষমাণ দায় নির্বাচন করুন')}
        >
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Deposit date', 'জমার তারিখ')}</span>
              <input type="date" className={INPUT_CLASS} value={depositDate} onChange={(event) => setDepositDate(event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Bank or cash account', 'ব্যাংক বা নগদ হিসাব')}</span>
              <select className={INPUT_CLASS} value={bankAccountId} onChange={(event) => setBankAccountId(event.target.value)}>
                <option value="">{L('Choose account', 'হিসাব নির্বাচন করুন')}</option>
                {banks.map((bank) => (
                  <option key={bank.id} value={bank.id}>{bank.name} · {humanizeEnumLabel(bank.kind, locale)}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Bank branch', 'ব্যাংক শাখা')}</span>
              <input className={INPUT_CLASS} value={bankBranch} maxLength={200} onChange={(event) => setBankBranch(event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Deposit reference', 'জমার রেফারেন্স')}</span>
              <input className={INPUT_CLASS} value={depositReference} maxLength={200} onChange={(event) => setDepositReference(event.target.value)} placeholder={L('Bank slip / A-Challan reference', 'ব্যাংক স্লিপ / এ-চালান রেফারেন্স')} />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Evidence reference', 'প্রমাণ রেফারেন্স')}</span>
              <input className={INPUT_CLASS} value={evidenceReference} maxLength={500} onChange={(event) => setEvidenceReference(event.target.value)} placeholder={L('Evidence file / acknowledgement reference', 'প্রমাণ ফাইল / স্বীকৃতি রেফারেন্স')} />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-ink-600">
              {L(`${selected.length} selected`, `${selected.length}টি নির্বাচিত`)} · {L('Total', 'মোট')}{' '}
              <span className="font-mono font-semibold">{money(total)}</span>
            </p>
            <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || selected.length === 0} onClick={() => void deposit()}>
              <Banknote size={15} /> {busy ? L('Posting…', 'পোস্ট হচ্ছে…') : L('Post treasury challan', 'ট্রেজারি চালান পোস্ট করুন')}
            </button>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-ink-400">
            {L(
              'Posting clears the selected withholding control balances against the bank account, marks the items as Deposited, and prepares corresponding Mushak 6.6 / TDS certificates.',
              'পোস্ট করলে নির্বাচিত উৎসে কর দায় ব্যাংক হিসাবের বিপরীতে সমন্বয় হয়, আইটেমগুলো জমাকৃত হিসেবে চিহ্নিত হয় এবং সংশ্লিষ্ট মূসক ৬.৬ / টিডিএস সনদ প্রস্তুত হয়।',
            )}
          </p>
        </SectionCard>
      ) : null}
    </div>
  );
}

function ChallanSummaryPanel({
  companyId,
  canView,
  onError,
}: {
  companyId: string;
  canView: boolean;
  onError: (value: string | null) => void;
}) {
  const { locale, money, experienceMode } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [entries, setEntries] = useState<TreasuryLiability[]>([]);
  const [loading, setLoading] = useState(false);
  const [grouping, setGrouping] = useState<'MONTHLY' | 'QUARTERLY'>('QUARTERLY');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'DEPOSITED'>('ALL');
  const [taxFilter, setTaxFilter] = useState<TreasuryTaxType | ''>('');
  const [fiscalYearFilter, setFiscalYearFilter] = useState<string>('ALL');

  const load = useCallback(async () => {
    if (!companyId || !canView) return;
    setLoading(true);
    onError(null);
    try {
      const response = await treasuryApi.liabilities(companyId, { limit: 500 });
      setEntries(response.entries.filter((item) => item.status !== 'REVERSED'));
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, canView, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const enriched = useMemo(() => {
    return entries.map((entry) => {
      const yearMonth = resolveLiabilityYearMonth(entry);
      const q = resolveBdFiscalQuarter(yearMonth);
      return {
        ...entry,
        yearMonth,
        fiscalYear: q.fiscalYear,
        quarter: q.quarter,
        quarterLabelEn: q.quarterLabelEn,
        quarterLabelBn: q.quarterLabelBn,
      };
    });
  }, [entries]);

  const fiscalYears = useMemo(() => {
    return Array.from(new Set(enriched.map((item) => item.fiscalYear))).sort((a, b) => b.localeCompare(a));
  }, [enriched]);

  const filtered = useMemo(() => {
    return enriched.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (taxFilter && item.taxType !== taxFilter) return false;
      if (fiscalYearFilter !== 'ALL' && item.fiscalYear !== fiscalYearFilter) return false;
      return true;
    });
  }, [enriched, statusFilter, taxFilter, fiscalYearFilter]);

  const kpis = useMemo(() => {
    let totalBase = 0n;
    let totalTax = 0n;
    let pendingTax = 0n;
    let depositedTax = 0n;
    const econCodes = new Set<string>();
    for (const item of filtered) {
      const base = BigInt(item.basePoisha || '0');
      const amt = BigInt(item.amountPoisha || '0');
      totalBase += base;
      totalTax += amt;
      if (item.status === 'PENDING') pendingTax += amt;
      if (item.status === 'DEPOSITED') depositedTax += amt;
      if (item.economicCode?.trim()) econCodes.add(item.economicCode.trim());
    }
    return {
      totalBase,
      totalTax,
      pendingTax,
      depositedTax,
      econCount: econCodes.size,
      itemCount: filtered.length,
    };
  }, [filtered]);

  interface ChallanBucket {
    key: string;
    periodSort: string;
    periodLabelEn: string;
    periodLabelBn: string;
    fiscalYear: string;
    quarter: BdFiscalQuarterKey;
    taxType: TreasuryTaxType;
    economicCode: string;
    count: number;
    basePoisha: bigint;
    taxPoisha: bigint;
    pendingPoisha: bigint;
    depositedPoisha: bigint;
    items: typeof filtered;
  }

  const buckets = useMemo<ChallanBucket[]>(() => {
    const map = new Map<string, ChallanBucket>();
    for (const item of filtered) {
      const econ = item.economicCode?.trim() || 'UNASSIGNED';
      const periodKey = grouping === 'MONTHLY' ? item.yearMonth : `${item.fiscalYear}-${item.quarter}`;
      const bucketKey = `${periodKey}|${item.taxType}|${econ}`;
      let bucket = map.get(bucketKey);
      if (!bucket) {
        bucket = {
          key: bucketKey,
          periodSort: grouping === 'MONTHLY' ? item.yearMonth : `${item.fiscalYear}-${item.quarter}`,
          periodLabelEn:
            grouping === 'MONTHLY' ? `${item.yearMonth} (${item.quarter})` : `${item.fiscalYear} · ${item.quarterLabelEn}`,
          periodLabelBn:
            grouping === 'MONTHLY' ? `${item.yearMonth} (${item.quarter})` : `${item.fiscalYear} · ${item.quarterLabelBn}`,
          fiscalYear: item.fiscalYear,
          quarter: item.quarter,
          taxType: item.taxType,
          economicCode: econ,
          count: 0,
          basePoisha: 0n,
          taxPoisha: 0n,
          pendingPoisha: 0n,
          depositedPoisha: 0n,
          items: [],
        };
        map.set(bucketKey, bucket);
      }
      const base = BigInt(item.basePoisha || '0');
      const amt = BigInt(item.amountPoisha || '0');
      bucket.count += 1;
      bucket.basePoisha += base;
      bucket.taxPoisha += amt;
      if (item.status === 'PENDING') bucket.pendingPoisha += amt;
      if (item.status === 'DEPOSITED') bucket.depositedPoisha += amt;
      bucket.items.push(item);
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        b.periodSort.localeCompare(a.periodSort) ||
        a.taxType.localeCompare(b.taxType) ||
        a.economicCode.localeCompare(b.economicCode),
    );
  }, [filtered, grouping]);

  const exportBatchSummaryCsv = () => {
    const headers = [
      'Period',
      'Fiscal Year',
      'Quarter',
      'Tax Type',
      'Economic Code',
      'Liability Count',
      'Base Amount (BDT)',
      'Total Withheld (BDT)',
      'Pending Deposit (BDT)',
      'Deposited (BDT)',
    ];
    const rows = buckets.map((b) => [
      b.periodLabelEn,
      b.fiscalYear,
      b.quarter,
      b.taxType,
      b.economicCode === 'UNASSIGNED' ? 'Unassigned' : b.economicCode,
      b.count,
      formatPoisha(b.basePoisha),
      formatPoisha(b.taxPoisha),
      formatPoisha(b.pendingPoisha),
      formatPoisha(b.depositedPoisha),
    ]);
    downloadCsvFile(`a-challan-summary-${grouping.toLowerCase()}-${todayIso()}.csv`, headers, rows);
  };

  const exportItemsCsv = (subset: typeof filtered, filenamePrefix: string) => {
    const headers = [
      'Fiscal Year',
      'Fiscal Quarter',
      'Month',
      'Tax Period',
      'Tax Type',
      'Economic Code',
      'Status',
      'Party Code',
      'Party Name',
      'Source Document',
      'Supplier Invoice',
      'Base Amount (BDT)',
      'Rate (%)',
      'Withheld Tax (BDT)',
      'Challan Number',
      'Deposited Date',
    ];
    const rows = subset.map((item) => [
      item.fiscalYear,
      item.quarterLabelEn,
      item.yearMonth,
      item.taxPeriod,
      item.taxType,
      item.economicCode ?? 'Unassigned',
      humanizeEnumLabel(item.status, 'en-BD'),
      item.partyCode,
      item.partyNameEn,
      item.paymentNumber ?? item.billNo ?? '',
      item.supplierInvoiceNo ?? '',
      formatPoisha(BigInt(item.basePoisha || '0')),
      ratePercent(item.rateBps),
      formatPoisha(BigInt(item.amountPoisha || '0')),
      item.challanNumber ?? '',
      item.depositedAt ? item.depositedAt.slice(0, 10) : '',
    ]);
    downloadCsvFile(`${filenamePrefix}-${todayIso()}.csv`, headers, rows);
  };

  if (!canView) {
    return <Notice message={L('You do not have permission to view the treasury challan summary.', 'ট্রেজারি চালান সারসংক্ষেপ দেখার অনুমতি আপনার নেই।')} tone="warning" />;
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="ql-apple-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ql-ink-muted">
            {L('Taxable Base', 'করযোগ্য ভিত্তি')}
          </p>
          <p className="mt-1.5 font-mono text-[20px] font-bold tracking-tight text-ql-ink">{money(kpis.totalBase)}</p>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L(`${kpis.itemCount} withholding entries`, `${kpis.itemCount}টি উৎসে কর এন্ট্রি`)}
          </p>
        </div>
        <div className="ql-apple-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ql-ink-muted">
            {L('Total Tax Withheld', 'মোট কর্তিত কর')}
          </p>
          <p className="mt-1.5 font-mono text-[20px] font-bold tracking-tight text-ql-ink">{money(kpis.totalTax)}</p>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L(`${kpis.econCount} Economic Codes active`, `${kpis.econCount}টি সক্রিয় অর্থনৈতিক কোড`)}
          </p>
        </div>
        <div className="ql-apple-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-amber-600 dark:text-amber-400">
            {L('Pending Deposit', 'জমার অপেক্ষায়')}
          </p>
          <p className="mt-1.5 font-mono text-[20px] font-bold tracking-tight text-amber-700 dark:text-amber-300">
            {money(kpis.pendingTax)}
          </p>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L('Ready for A-Challan / TR-6 batching', 'এ-চালান / টিআর-৬ ব্যাচিংয়ের জন্য প্রস্তুত')}
          </p>
        </div>
        <div className="ql-apple-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-emerald-600 dark:text-emerald-400">
            {L('Deposited via Challans', 'চালানের মাধ্যমে জমাকৃত')}
          </p>
          <p className="mt-1.5 font-mono text-[20px] font-bold tracking-tight text-emerald-700 dark:text-emerald-300">
            {money(kpis.depositedTax)}
          </p>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L('Cleared to treasury accounts', 'ট্রেজারি হিসাবে জমাকৃত')}
          </p>
        </div>
      </div>

      <SectionCard
        title={L('Monthly & Quarterly Challan Summary', 'মাসিক ও ত্রৈমাসিক চালান সারসংক্ষেপ')}
        kicker={
          experienceMode === 'guided'
            ? L('Group unsettled and deposited VDS, TDS, and Reverse-charge items by month or quarter for one-click A-Challan CSV export', 'সহজ এ-চালান সিএসভি রপ্তানির জন্য অজমাকৃত ও জমাকৃত ভিডিএস, টিডিএস এবং রিভার্স-চার্জ মাস বা ত্রৈমাসিক অনুযায়ী সাজান')
            : L('Economic Code batching across Bangladesh Fiscal Quarters (Q1 Jul–Sep, Q2 Oct–Dec, Q3 Jan–Mar, Q4 Apr–Jun)', 'বাংলাদেশ অর্থবছরের ত্রৈমাসিক (Q1–Q4) ও অর্থনৈতিক কোড অনুযায়ী এ-চালান ব্যাচিং')
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
              disabled={buckets.length === 0}
              onClick={exportBatchSummaryCsv}
            >
              <Download size={15} /> {L('Export Challan Summary CSV', 'চালান সারসংক্ষেপ সিএসভি ডাউনলোড')}
            </button>
            <button
              type="button"
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
              disabled={filtered.length === 0}
              onClick={() => exportItemsCsv(filtered, 'a-challan-itemized-schedule')}
            >
              <Download size={15} /> {L('Export Detailed Schedule CSV', 'বিস্তারিত তালিকা সিএসভি')}
            </button>
            <button type="button" className="ql-btn ql-btn-ghost min-h-10 text-[13px]" onClick={() => void load()}>
              <RefreshCw size={15} /> {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        }
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="mb-1.5 block text-[12px] font-semibold text-ink-700">{L('Grouping period', 'বিভাজন ধরন')}</span>
            <div className="ql-pill-switch">
              <button
                type="button"
                className="ql-pill-option"
                data-active={grouping === 'MONTHLY'}
                onClick={() => setGrouping('MONTHLY')}
              >
                {L('Monthly', 'মাসিক')}
              </button>
              <button
                type="button"
                className="ql-pill-option"
                data-active={grouping === 'QUARTERLY'}
                onClick={() => setGrouping('QUARTERLY')}
              >
                {L('Fiscal Quarter (Q1–Q4)', 'অর্থবছরের ত্রৈমাসিক (Q1–Q4)')}
              </button>
            </div>
          </div>

          <div className="grid flex-1 gap-2 sm:max-w-2xl sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Fiscal year', 'অর্থবছর')}</span>
              <select className={INPUT_CLASS} value={fiscalYearFilter} onChange={(e) => setFiscalYearFilter(e.target.value)}>
                <option value="ALL">{L('All fiscal years', 'সকল অর্থবছর')}</option>
                {fiscalYears.map((fy) => (
                  <option key={fy} value={fy}>FY {fy}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Liability status', 'দায়ের অবস্থা')}</span>
              <select
                className={INPUT_CLASS}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="ALL">{L('Pending & Deposited', 'অপেক্ষমাণ ও জমাকৃত')}</option>
                <option value="PENDING">{humanizeEnumLabel('PENDING', locale)}</option>
                <option value="DEPOSITED">{humanizeEnumLabel('DEPOSITED', locale)}</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Tax type', 'করের ধরন')}</span>
              <select
                className={INPUT_CLASS}
                value={taxFilter}
                onChange={(e) => setTaxFilter(e.target.value as typeof taxFilter)}
              >
                <option value="">{L('All tax types', 'সকল কর')}</option>
                <option value="VDS">{taxLabel('VDS', locale)}</option>
                <option value="TDS">{taxLabel('TDS', locale)}</option>
                <option value="REVERSE_CHARGE">{taxLabel('REVERSE_CHARGE', locale)}</option>
              </select>
            </label>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          {loading ? (
            <p className="py-6 text-[13px] text-ink-500">{L('Loading challan summary…', 'চালান সারসংক্ষেপ লোড হচ্ছে…')}</p>
          ) : buckets.length === 0 ? (
            <EmptyState
              title={L('No withholding liabilities in selected filters', 'নির্বাচিত ফিল্টারে কোনো উৎসে কর দায় নেই')}
              hint={L('Post supplier bills or payments with VDS/TDS, or widen your fiscal year and status filters.', 'ভিডিএস/টিডিএসসহ বিল বা পরিশোধ পোস্ট করুন অথবা ফিল্টার পরিবর্তন করুন।')}
            />
          ) : (
            <table className="w-full min-w-[980px] text-left text-[13px]">
              <thead className="text-[12px] uppercase tracking-[0.08em] text-ink-400">
                <tr>
                  <th className="px-2 py-2">{grouping === 'MONTHLY' ? L('Month', 'মাস') : L('Fiscal Quarter', 'অর্থবছরের ত্রৈমাসিক')}</th>
                  <th className="px-2 py-2">{L('Tax Type', 'করের ধরন')}</th>
                  <th className="px-2 py-2">{L('Economic Code', 'অর্থনৈতিক কোড')}</th>
                  <th className="px-2 py-2 text-right">{L('Items', 'সংখ্যা')}</th>
                  <th className="px-2 py-2 text-right">{L('Base Amount', 'ভিত্তিমূল্য')}</th>
                  <th className="px-2 py-2 text-right">{L('Tax Withheld', 'কর্তিত কর')}</th>
                  <th className="px-2 py-2 text-right">{L('Pending', 'অপেক্ষমাণ')}</th>
                  <th className="px-2 py-2 text-right">{L('Deposited', 'জমাকৃত')}</th>
                  <th className="px-2 py-2 text-right">{L('Batch CSV', 'ব্যাচ সিএসভি')}</th>
                </tr>
              </thead>
              <tbody>
                {buckets.map((bucket) => (
                  <tr key={bucket.key} className="border-t border-line/70">
                    <td className="px-2 py-2.5 font-semibold text-ink-900">
                      {L(bucket.periodLabelEn, bucket.periodLabelBn)}
                    </td>
                    <td className="px-2 py-2.5 text-ink-700">{taxLabel(bucket.taxType, locale)}</td>
                    <td className="px-2 py-2.5 font-mono">
                      {bucket.economicCode === 'UNASSIGNED' ? (
                        <span className="ql-badge ql-badge-warn">{L('Code needed', 'কোড প্রয়োজন')}</span>
                      ) : (
                        <span className="ql-scenario-chip">{bucket.economicCode}</span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono">{bucket.count}</td>
                    <td className="px-2 py-2.5 text-right font-mono">{money(bucket.basePoisha, { symbol: false })}</td>
                    <td className="px-2 py-2.5 text-right font-mono font-semibold text-ink-900">{money(bucket.taxPoisha, { symbol: false })}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-amber-700 dark:text-amber-300">
                      {money(bucket.pendingPoisha, { symbol: false })}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono text-emerald-700 dark:text-emerald-300">
                      {money(bucket.depositedPoisha, { symbol: false })}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <button
                        type="button"
                        className="ql-btn ql-btn-ghost min-h-8 px-2.5 text-[12px]"
                        onClick={() =>
                          exportItemsCsv(
                            bucket.items,
                            `a-challan-${bucket.periodSort}-${bucket.taxType.toLowerCase()}-${bucket.economicCode.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
                          )
                        }
                      >
                        <Download size={13} /> CSV
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </SectionCard>
    </div>
  );
}

function ChallansPanel({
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
      <SectionCard
        title={L('Treasury deposit register', 'ট্রেজারি জমা রেজিস্টার')}
        kicker={L('Posted A-Challans, bank evidence and linked withholding liabilities', 'পোস্টকৃত এ-চালান, ব্যাংক প্রমাণ এবং সংশ্লিষ্ট উৎসে কর দায়')}
        action={
          <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void load()}>
            <RefreshCw size={15} /> {L('Refresh', 'রিফ্রেশ')}
          </button>
        }
      >
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Status', 'অবস্থা')}</span>
            <select className={INPUT_CLASS} value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="POSTED">{humanizeEnumLabel('POSTED', locale)}</option>
              <option value="REVERSED">{humanizeEnumLabel('REVERSED', locale)}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ink-700">From</span>
            <input type="date" className={INPUT_CLASS} value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ink-700">To</span>
            <input type="date" className={INPUT_CLASS} value={to} onChange={(event) => setTo(event.target.value)} />
          </label>
          <div className="flex items-end">
            <p className="text-[12px] text-ink-500">{loading ? 'Loading…' : `${entries.length} challans`}</p>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          {entries.length === 0 ? (
            <EmptyState title="No treasury challans" hint="A posted deposit appears here with its journal, bank evidence and linked liabilities." />
          ) : (
            <table className="w-full min-w-[1050px] text-left text-[13px]">
              <thead className="text-[12px] uppercase tracking-[0.08em] text-ink-400">
                <tr>
                  <th className="px-2 py-2">Challan</th>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2">Bank</th>
                  <th className="px-2 py-2">Reference</th>
                  <th className="px-2 py-2 text-right">Total</th>
                  <th className="px-2 py-2 text-right">Items</th>
                  <th className="px-2 py-2">Journal</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id} className="border-t border-line/70">
                    <td className="px-2 py-2 font-mono font-semibold text-ink-900">{entry.challanNumber}</td>
                    <td className="px-2 py-2 text-ink-600">{formatDate(entry.depositDate)}</td>
                    <td className="px-2 py-2 text-ink-700">{entry.bankAccountName}<span className="block text-[12px] text-ink-400">{entry.bankBranch}</span></td>
                    <td className="px-2 py-2 text-ink-600">{entry.depositReference}</td>
                    <td className="px-2 py-2 text-right font-mono font-semibold">{entry.totalBdt}</td>
                    <td className="px-2 py-2 text-right font-mono">{entry.items.length}</td>
                    <td className="px-2 py-2 text-ink-600">{entry.journalNumber ?? '—'}</td>
                    <td className="px-2 py-2">{statusChip(entry.status, locale)}</td>
                    <td className="px-2 py-2 text-right">
                      <button type="button" className="ql-btn ql-btn-ghost min-h-9 text-[12px]" onClick={() => setSelected(entry)}>
                        {L('Open', 'খুলুন')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </SectionCard>

      {selected ? (
        <SectionCard
          title={`${L('Challan', 'চালান')} ${selected.challanNumber}`}
          kicker={`${formatDate(selected.depositDate)} · ${selected.bankAccountName} · ${selected.bankBranch}`}
          action={statusChip(selected.status, locale)}
        >
          <div className="grid gap-2 text-[13px] sm:grid-cols-4">
            <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2"><p className="text-[12px] text-ink-400">{L('Deposit reference', 'জমার রেফারেন্স')}</p><p className="mt-1 font-mono text-ink-900">{selected.depositReference}</p></div>
            <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2"><p className="text-[12px] text-ink-400">{L('Evidence', 'প্রমাণ')}</p><p className="mt-1 truncate text-ink-900" title={selected.evidenceReference}>{selected.evidenceReference}</p></div>
            <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2"><p className="text-[12px] text-ink-400">{L('Journal', 'জার্নাল')}</p><p className="mt-1 font-mono text-ink-900">{selected.journalNumber ?? '—'}</p></div>
            <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2"><p className="text-[12px] text-ink-400">{L('Total', 'মোট')}</p><p className="mt-1 font-mono font-semibold text-ink-900">{money(BigInt(selected.totalPoisha || '0'))}</p></div>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[13px]">
              <thead className="text-[12px] uppercase tracking-[0.08em] text-ink-400">
                <tr>
                  <th className="px-2 py-2">{L('Tax', 'কর')}</th>
                  <th className="px-2 py-2">{L('Period', 'সময়কাল')}</th>
                  <th className="px-2 py-2">{L('Party', 'পক্ষ')}</th>
                  <th className="px-2 py-2">{L('Source', 'উৎস')}</th>
                  <th className="px-2 py-2">{L('Economic code', 'অর্থনৈতিক কোড')}</th>
                  <th className="px-2 py-2 text-right">{L('Amount', 'পরিমাণ')}</th>
                  <th className="px-2 py-2">{L('Certificate', 'প্রত্যয়নপত্র')}</th>
                </tr>
              </thead>
              <tbody>
                {selected.items.map((item) => (
                  <tr key={item.id} className="border-t border-line/70">
                    <td className="px-2 py-2 font-semibold text-ink-900">{taxLabel(item.taxType, locale)}</td>
                    <td className="px-2 py-2 text-ink-600">{item.taxPeriod}</td>
                    <td className="px-2 py-2 text-ink-700">{item.partyNameEn}</td>
                    <td className="px-2 py-2 text-ink-600">{item.paymentNumber ?? item.billNo ?? '—'}</td>
                    <td className="px-2 py-2 font-mono text-ink-700">{item.economicCode}</td>
                    <td className="px-2 py-2 text-right font-mono font-semibold">{item.amountBdt}</td>
                    <td className="px-2 py-2 text-ink-600">{item.certificateNumber ?? L('Not linked', 'সংযুক্ত নয়')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {canReverse && selected.status === 'POSTED' ? (
            <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
              <p className="text-[13px] font-semibold text-amber-800 dark:text-amber-200">
                {L(
                  'Reversing this deposit returns the linked liabilities to Pending Deposit, cancels draft certificates, and records a reversing journal entry.',
                  'এই জমা রিভার্স করলে সংশ্লিষ্ট দায়গুলো জমার অপেক্ষায় ফিরে যাবে, খসড়া সনদ বাতিল হবে এবং একটি বিপরীত জার্নাল যুক্ত হবে।',
                )}
              </p>
              {!reverseOpen ? (
                <button type="button" className="ql-btn ql-btn-secondary mt-3 min-h-11 text-[13px]" onClick={() => setReverseOpen(true)}>
                  <RotateCcw size={15} /> Reverse deposit
                </button>
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ink-700">Reversal date</span>
                    <input type="date" className={INPUT_CLASS} value={reverseDate} onChange={(event) => setReverseDate(event.target.value)} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ink-700">Reason</span>
                    <input className={INPUT_CLASS} value={reverseReason} maxLength={500} onChange={(event) => setReverseReason(event.target.value)} />
                  </label>
                  <div className="flex gap-2 sm:col-span-2">
                    <button type="button" className="ql-btn ql-btn-danger min-h-11 text-[13px]" disabled={busy || reverseReason.trim().length < 3} onClick={() => void reverse()}>
                      <XCircle size={15} /> {busy ? 'Reversing…' : 'Confirm reversal'}
                    </button>
                    <button type="button" className="ql-btn ql-btn-ghost min-h-11 text-[13px]" onClick={() => setReverseOpen(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </SectionCard>
      ) : null}
    </div>
  );
}

function CertificatesPanel({
  companyId,
  canApprove,
  busy,
  onBusy,
  onError,
  onNotice,
}: {
  companyId: string;
  canApprove: boolean;
  busy: boolean;
  onBusy: (value: boolean) => void;
  onError: (value: string | null) => void;
  onNotice: (value: string | null) => void;
}) {
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [entries, setEntries] = useState<TreasuryCertificate[]>([]);
  const [status, setStatus] = useState<TreasuryCertificateStatus | ''>('DRAFT');
  const [type, setType] = useState<'VDS' | 'TDS' | ''>('');
  const [direction, setDirection] = useState<'ISSUED' | 'RECEIVED' | ''>('');
  const [selected, setSelected] = useState<TreasuryCertificate | null>(null);
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [loading, setLoading] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [customers, setCustomers] = useState<Party[]>([]);
  const [customerPartyId, setCustomerPartyId] = useState('');
  const [customerCertNo, setCustomerCertNo] = useState('');
  const [customerCertDate, setCustomerCertDate] = useState(todayIso());
  const [customerBaseBdt, setCustomerBaseBdt] = useState('');
  const [customerTaxBdt, setCustomerTaxBdt] = useState('');
  const [customerEvidence, setCustomerEvidence] = useState('');

  useEffect(() => {
    if (!companyId) return;
    masterApi
      .parties(companyId, { type: 'CUSTOMER', pageSize: 100 })
      .then((res) => setCustomers(res.parties))
      .catch(() => {});
  }, [companyId]);

  const load = useCallback(async () => {
    setLoading(true);
    onError(null);
    try {
      const response = await treasuryApi.certificates(companyId, {
        ...(status ? { status } : {}),
        ...(type ? { type } : {}),
        ...(direction ? { direction } : {}),
        limit: 200,
      });
      setEntries(response.entries);
      setSelected((current) => response.entries.find((entry) => entry.id === current?.id) ?? null);
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, status, type, direction, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const cancel = async () => {
    if (!selected) return;
    onBusy(true);
    onError(null);
    onNotice(null);
    try {
      const response = await treasuryApi.cancelCertificate(companyId, selected.id, reason);
      setSelected(response.certificate);
      setReason('');
      await load();
      onNotice(
        L(
          'Certificate cancelled with audit reason recorded.',
          'অডিট কারণসহ প্রত্যয়নপত্রটি বাতিল করা হয়েছে।',
        ),
      );
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      onBusy(false);
    }
  };

  const reissue = async () => {
    if (!selected) return;
    onBusy(true);
    onError(null);
    onNotice(null);
    try {
      const response = await treasuryApi.reissueCertificate(companyId, selected.id, reason, evidence || null);
      setSelected(response.certificate);
      setReason('');
      setEvidence('');
      await load();
      onNotice(
        L(
          'Replacement certificate issued from the linked liability while retaining the superseded record in history.',
          'পূর্বের রেকর্ড ইতিহাসে রেখেই সংশ্লিষ্ট দায় থেকে প্রতিস্থাপন প্রত্যয়নপত্র ইস্যু করা হয়েছে।',
        ),
      );
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      onBusy(false);
    }
  };

  const handleRecordCustomer = async () => {
    if (!customerPartyId || !customerCertNo.trim() || !customerTaxBdt) return;
    onBusy(true);
    onError(null);
    try {
      const basePoisha = Math.round((parseFloat(customerBaseBdt) || 0) * 100);
      const taxPoisha = Math.round((parseFloat(customerTaxBdt) || 0) * 100);
      await treasuryApi.recordCustomerCertificate(companyId, {
        partyId: customerPartyId,
        certificateNumber: customerCertNo.trim(),
        certificateDate: customerCertDate,
        basePoisha: basePoisha.toString(),
        taxPoisha: taxPoisha.toString(),
        evidenceReference: customerEvidence.trim() || null,
      });
      setCustomerModalOpen(false);
      setCustomerCertNo('');
      setCustomerBaseBdt('');
      setCustomerTaxBdt('');
      await load();
      onNotice('Customer Mushak 6.6 certificate recorded successfully. Linked to Mushak 9.1 Note 29 decreasing adjustment.');
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      onBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <SectionCard
        title={L('Withholding certificates', 'উৎসে কর প্রত্যয়নপত্র')}
        kicker={L('Prepared from settled VDS & TDS deposits and customer Note 29 records', 'জমাকৃত ভিডিএস ও টিডিএস চালান এবং গ্রাহক নোট ২৯ রেকর্ড থেকে প্রস্তুত')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="ql-btn ql-btn-primary min-h-11 text-[13px]"
              onClick={() => setCustomerModalOpen(true)}
            >
              <Plus size={15} /> {L('Record Customer Mushak 6.6 (Note 29)', 'গ্রাহক মূসক ৬.৬ রেকর্ড করুন (নোট ২৯)')}
            </button>
            <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void load()}>
              <RefreshCw size={15} /> {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        }
      >
        <div className="mt-1 grid gap-2 sm:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Status', 'অবস্থা')}</span>
            <select className={INPUT_CLASS} value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="DRAFT">{humanizeEnumLabel('DRAFT', locale)}</option>
              <option value="CANCELLED">{humanizeEnumLabel('CANCELLED', locale)}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Type', 'ধরন')}</span>
            <select className={INPUT_CLASS} value={type} onChange={(event) => setType(event.target.value as typeof type)}>
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="VDS">{taxLabel('VDS', locale)}</option>
              <option value="TDS">{taxLabel('TDS', locale)}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('Direction', 'দিক')}</span>
            <select className={INPUT_CLASS} value={direction} onChange={(event) => setDirection(event.target.value as typeof direction)}>
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="ISSUED">{humanizeEnumLabel('ISSUED', locale)}</option>
              <option value="RECEIVED">{humanizeEnumLabel('RECEIVED', locale)}</option>
            </select>
          </label>
          <div className="flex items-end">
            <p className="text-[12px] text-ink-500">
              {loading ? L('Loading…', 'লোড হচ্ছে…') : L(`${entries.length} certificates`, `${entries.length}টি প্রত্যয়নপত্র`)}
            </p>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          {entries.length === 0 ? (
            <EmptyState
              title={L('No certificates in this view', 'এই তালিকায় কোনো প্রত্যয়নপত্র নেই')}
              hint={L('Certificates appear when VDS or TDS liabilities are deposited, or when you record a customer Mushak 6.6 deduction under Note 29.', 'ভিডিএস বা টিডিএস দায় জমা হলে অথবা নোট ২৯ এর অধীনে গ্রাহকের মূসক ৬.৬ সনদ রেকর্ড করলে তা এখানে দেখা যাবে।')}
            />
          ) : (
            <table className="w-full min-w-[1150px] text-left text-[13px]">
              <thead className="text-[12px] uppercase tracking-[0.08em] text-ink-400">
                <tr>
                  <th className="px-2 py-2">{L('Number', 'নম্বর')}</th>
                  <th className="px-2 py-2">{L('Type', 'ধরন')}</th>
                  <th className="px-2 py-2">{L('Direction', 'দিক')}</th>
                  <th className="px-2 py-2">{L('Party', 'পক্ষ')}</th>
                  <th className="px-2 py-2">{L('Source', 'উৎস')}</th>
                  <th className="px-2 py-2">{L('Date', 'তারিখ')}</th>
                  <th className="px-2 py-2 text-right">{L('Base', 'ভিত্তি')}</th>
                  <th className="px-2 py-2 text-right">{L('Tax', 'কর')}</th>
                  <th className="px-2 py-2">{L('Status', 'অবস্থা')}</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id} className="border-t border-line/70">
                    <td className="px-2 py-2 font-mono font-semibold text-ink-900">{entry.certificateNumber}</td>
                    <td className="px-2 py-2 font-semibold text-ink-800">{entry.certificateType}</td>
                    <td className="px-2 py-2 text-ink-600">{humanizeEnumLabel(entry.direction, locale)}</td>
                    <td className="px-2 py-2 text-ink-700">{entry.partyNameEn}<span className="block text-[12px] text-ink-400">{entry.partyCode}</span></td>
                    <td className="px-2 py-2 text-ink-600">
                      {entry.originalDocumentNo ?? entry.paymentNumber ?? '—'}
                      {entry.challanNumber ? <span className="block text-[12px] text-ink-400">{entry.challanNumber}</span> : null}
                    </td>
                    <td className="px-2 py-2 text-ink-600">{formatDate(entry.certificateDate)}</td>
                    <td className="px-2 py-2 text-right font-mono">{money(BigInt(entry.basePoisha || '0'), { symbol: false })}</td>
                    <td className="px-2 py-2 text-right font-mono font-semibold">{money(BigInt(entry.taxPoisha || '0'), { symbol: false })}</td>
                    <td className="px-2 py-2">
                      {statusChip(entry.status, locale)}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <button type="button" className="ql-btn ql-btn-ghost min-h-9 text-[12px]" onClick={() => { setSelected(entry); setReason(''); setEvidence(''); }}>
                        {L('Open', 'খুলুন')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </SectionCard>

      {selected ? (
        <SectionCard
          title={`${L('Certificate', 'প্রত্যয়নপত্র')} ${selected.certificateNumber}`}
          kicker={`${selected.certificateType} · ${humanizeEnumLabel(selected.direction, locale)} · ${selected.partyNameEn}`}
          action={
            <div className="flex items-center gap-2">
              {statusChip(selected.status, locale)}
              <button
                type="button"
                className="ql-btn ql-btn-secondary min-h-9 px-2.5 text-[12px]"
                onClick={() => setPrintModalOpen(true)}
              >
                <Printer size={13} /> {L('Mushak 6.6 Preview', 'মূসক ৬.৬ প্রিভিউ')}
              </button>
            </div>
          }
        >
          <div className="grid gap-2 text-[13px] sm:grid-cols-4">
            <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2"><p className="text-[12px] text-ink-400">{L('Source bill', 'উৎস বিল')}</p><p className="mt-1 text-ink-900">{selected.originalDocumentNo ?? '—'}</p></div>
            <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2"><p className="text-[12px] text-ink-400">{L('Payment', 'পরিশোধ')}</p><p className="mt-1 text-ink-900">{selected.paymentNumber ?? '—'}</p></div>
            <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2"><p className="text-[12px] text-ink-400">{L('Base', 'ভিত্তি')}</p><p className="mt-1 font-mono text-ink-900">{money(BigInt(selected.basePoisha || '0'))}</p></div>
            <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2"><p className="text-[12px] text-ink-400">{L('Tax', 'কর')}</p><p className="mt-1 font-mono font-semibold text-ink-900">{money(BigInt(selected.taxPoisha || '0'))}</p></div>
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-ink-500">
            {L(
              'Prepared from the linked withholding liability. Cancellation or reissue appends an audit record while preserving the original entry.',
              'সংশ্লিষ্ট উৎসে কর দায় থেকে প্রস্তুত। বাতিল বা পুনঃইস্যু করলে পূর্বের এন্ট্রি অক্ষুণ্ণ রেখে অডিট রেকর্ড যুক্ত হয়।',
            )}
          </p>
          {canApprove && selected.status === 'DRAFT' ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ink-700">Cancellation / reissue reason</span>
                <input className={INPUT_CLASS} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ink-700">Replacement evidence reference (optional)</span>
                <input className={INPUT_CLASS} value={evidence} maxLength={500} onChange={(event) => setEvidence(event.target.value)} />
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" disabled={busy || reason.trim().length < 3} onClick={() => void cancel()}>
                  <XCircle size={15} /> Cancel draft
                </button>
                <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || reason.trim().length < 3} onClick={() => void reissue()}>
                  <FileCheck2 size={15} /> Cancel and reissue draft
                </button>
              </div>
            </div>
          ) : null}
          {selected.status === 'CANCELLED' && canApprove && selected.challanId ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ink-700">Reissue reason</span>
                <input className={INPUT_CLASS} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
              </label>
              <div className="flex items-end">
                <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || reason.trim().length < 3} onClick={() => void reissue()}>
                  <FileCheck2 size={15} /> Reissue draft
                </button>
              </div>
            </div>
          ) : null}
        </SectionCard>
      ) : null}

      {/* Record Customer Mushak 6.6 Modal (Note 29) */}
      {customerModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="ql-card w-full max-w-lg p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-ql-border pb-3">
              <div>
                <span className="ql-badge ql-badge-neutral text-[11px] font-bold uppercase">Mushak 9.1 Note 29</span>
                <h3 className="mt-1 text-[16px] font-bold text-ink-900">
                  Record Customer Mushak 6.6 Certificate
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCustomerModalOpen(false)}
                className="ql-btn ql-btn-ghost min-h-8 px-2 text-ink-500"
              >
                <XCircle size={18} />
              </button>
            </div>

            <p className="text-[12px] leading-relaxed text-ink-500">
              Record the VDS certificate issued by your customer upon making payment. This certificate backs your decreasing adjustment claim in Note 29 of the Mushak 9.1 VAT Return.
            </p>

            <div className="space-y-3 text-[13px]">
              <label className="block">
                <span className="mb-1 block font-semibold text-ink-700">Customer</span>
                <select
                  className={INPUT_CLASS}
                  value={customerPartyId}
                  onChange={(e) => setCustomerPartyId(e.target.value)}
                >
                  <option value="">Select Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.nameEn} {c.bin ? `(BIN: ${c.bin})` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block font-semibold text-ink-700">Certificate #</span>
                  <input
                    className={INPUT_CLASS}
                    placeholder="e.g. 6.6/2026-27/00142"
                    value={customerCertNo}
                    onChange={(e) => setCustomerCertNo(e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-ink-700">Issue Date</span>
                  <input
                    type="date"
                    className={INPUT_CLASS}
                    value={customerCertDate}
                    onChange={(e) => setCustomerCertDate(e.target.value)}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block font-semibold text-ink-700">Taxable Base (BDT)</span>
                  <input
                    className={INPUT_CLASS}
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={customerBaseBdt}
                    onChange={(e) => setCustomerBaseBdt(e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-ink-700">VDS Deducted (BDT)</span>
                  <input
                    className={INPUT_CLASS}
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={customerTaxBdt}
                    onChange={(e) => setCustomerTaxBdt(e.target.value)}
                  />
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block font-semibold text-ink-700">Scan / Evidence Reference</span>
                <input
                  className={INPUT_CLASS}
                  placeholder="e.g. evidence/customer-mushak66.pdf"
                  value={customerEvidence}
                  onChange={(e) => setCustomerEvidence(e.target.value)}
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-ql-border pt-4">
              <button
                type="button"
                onClick={() => setCustomerModalOpen(false)}
                className="ql-btn ql-btn-ghost min-h-10 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!customerPartyId || !customerCertNo.trim() || !customerTaxBdt}
                onClick={() => void handleRecordCustomer()}
                className="ql-btn ql-btn-primary min-h-10 text-[13px]"
              >
                Save Certificate
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Bilingual Mushak 6.6 PDF / Print Preview Modal */}
      {printModalOpen && selected ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-3xl rounded-xl bg-white p-8 text-black shadow-2xl space-y-6 my-8">
            <div className="flex items-center justify-between border-b border-gray-300 pb-3">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-gray-500">
                Statutory Certificate Preview · NBR Rule 40(1)(f)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="ql-btn ql-btn-primary min-h-9 px-3 text-[12px]"
                >
                  <Printer size={13} /> Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPrintModalOpen(false)}
                  className="ql-btn ql-btn-ghost min-h-9 px-2 text-gray-600"
                >
                  <XCircle size={18} />
                </button>
              </div>
            </div>

            {/* Official NBR Mushak 6.6 Header */}
            <div className="text-center space-y-1">
              <p className="text-[14px] font-semibold">গণপ্রজাতন্ত্রী বাংলাদেশ সরকার</p>
              <p className="text-[12px]">জাতীয় রাজস্ব বোর্ড</p>
              <h2 className="text-[16px] font-bold mt-2">উৎসে কর কর্তন সনদপত্র</h2>
              <p className="text-[11px] text-gray-600">[ বিধি ৪০ এর উপ-বিধি (১) এর দফা (চ) দ্রষ্টব্য ]</p>
              <p className="text-[14px] font-mono font-bold text-gray-800 mt-1">মূসক-৬.৬</p>
            </div>

            <div className="flex justify-between text-[12px] border-b border-gray-200 pb-2">
              <div>
                <p>সনদপত্র নম্বর (Certificate No): <strong className="font-mono">{selected.certificateNumber}</strong></p>
              </div>
              <div>
                <p>ইস্যুর তারিখ (Issue Date): <strong>{selected.certificateDate}</strong></p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-[12px] bg-gray-50 p-4 rounded-lg">
              <div>
                <p className="font-bold text-gray-700">উৎসে কর কর্তনকারী কর্তৃপক্ষ (Deduction Authority):</p>
                <p className="mt-1 font-semibold">Fintuity Suite Demo Company Ltd.</p>
                <p className="text-gray-600">বিআইএন (BIN): 001234567-0101</p>
                <p className="text-gray-600">ঠিকানা: গুলশান-২, ঢাকা-১২১২</p>
              </div>
              <div>
                <p className="font-bold text-gray-700">সরবরাহকারী / পক্ষ (Supplier / Party):</p>
                <p className="mt-1 font-semibold">{selected.partyNameEn}</p>
                <p className="text-gray-600">কোড (Code): {selected.partyCode}</p>
                <p className="text-gray-600">দিক (Direction): {humanizeEnumLabel(selected.direction, locale)}</p>
              </div>
            </div>

            {/* Table of Deduction Details */}
            <table className="w-full border border-gray-300 text-[11px] text-left">
              <thead className="bg-gray-100 border-b border-gray-300">
                <tr>
                  <th className="border-r border-gray-300 p-2 text-center">ক্রমিক</th>
                  <th className="border-r border-gray-300 p-2">চালানপত্র / বিল নং</th>
                  <th className="border-r border-gray-300 p-2">তারিখ</th>
                  <th className="border-r border-gray-300 p-2 text-right">মূল্য (কর ব্যতীত)</th>
                  <th className="border-r border-gray-300 p-2 text-right">কর্তিত মূসক</th>
                  <th className="p-2">ট্রেজারি চালান ও কোড</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border-r border-gray-300 p-2 text-center font-mono">১</td>
                  <td className="border-r border-gray-300 p-2 font-mono">
                    {selected.originalDocumentNo ?? selected.paymentNumber ?? '—'}
                  </td>
                  <td className="border-r border-gray-300 p-2">{selected.certificateDate}</td>
                  <td className="border-r border-gray-300 p-2 text-right font-mono font-semibold">
                    ৳{selected.baseBdt}
                  </td>
                  <td className="border-r border-gray-300 p-2 text-right font-mono font-bold text-black">
                    ৳{selected.taxBdt}
                  </td>
                  <td className="p-2 font-mono text-[10px]">
                    {selected.challanNumber ? (
                      <div>
                        <strong>{selected.challanNumber}</strong>
                        <div className="text-gray-500">1/1141/0010/0311</div>
                      </div>
                    ) : (
                      'Pending Deposit'
                    )}
                  </td>
                </tr>
              </tbody>
            </table>

            <div className="text-[12px] space-y-1 text-gray-700 bg-gray-50 p-3 rounded">
              <p>
                প্রত্যয়ন করা যাইতেছে যে, উপরোল্লিখিত বিলের বিপরীতে প্রযোজ্য মূসক আইন, ২০১২ এর ধারা ৪৯ অনুযায়ী নির্ধারিত হারে উৎসে কর কর্তনপূর্বক সরকারি ট্রেজারিতে জমা প্রদান করা হইয়াছে।
              </p>
            </div>

            <div className="flex justify-between pt-12 text-[12px]">
              <div className="text-center">
                <div className="border-t border-gray-400 w-44 pt-1 font-semibold">প্রস্তুতকারী (Prepared By)</div>
                <div className="text-[10px] text-gray-500">{selected.createdByName}</div>
              </div>
              <div className="text-center">
                <div className="border-t border-gray-400 w-44 pt-1 font-semibold">দায়িত্বপ্রাপ্ত কর্মকর্তা (Officer)</div>
                <div className="text-[10px] text-gray-500">সিলমোহর ও স্বাক্ষর</div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ProofPanel({ companyId, canView, onError }: { companyId: string; canView: boolean; onError: (value: string | null) => void }) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [asOf, setAsOf] = useState(todayIso());
  const [proof, setProof] = useState<TreasuryProof | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    onError(null);
    try {
      const response = await treasuryApi.proof(companyId, asOf);
      setProof(response.proof);
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, asOf, canView, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canView) return <Notice message={L('You do not have permission to view treasury reconciliation.', 'ট্রেজারি মিলকরণ দেখার অনুমতি আপনার নেই।')} tone="warning" />;

  return (
    <div className="space-y-4">
      <SectionCard
        title={L('Treasury control reconciliation', 'ট্রেজারি নিয়ন্ত্রণ মিলকরণ')}
        kicker={L('Pending liabilities reconciled against VDS, TDS, and reverse-charge control accounts', 'অপেক্ষমাণ দায় এবং ভিডিএস, টিডিএস ও রিভার্স-চার্জ কন্ট্রোল হিসাবের মিলকরণ')}
        action={
          <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void load()}>
            <RefreshCw size={15} /> {L('Refresh', 'রিফ্রেশ')}
          </button>
        }
      >
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ink-700">{L('As-of date', 'হিসাবের তারিখ')}</span>
            <input type="date" className={INPUT_CLASS} value={asOf} onChange={(event) => setAsOf(event.target.value)} />
          </label>
          <div className="flex items-end">
            <p className="text-[12px] text-ink-500">{loading ? L('Loading…', 'লোড হচ্ছে…') : L('Outstanding liabilities reconciled to the general ledger.', 'অপেক্ষমাণ দায় সাধারণ খতিয়ানের সাথে মিলানো হয়েছে।')}</p>
          </div>
        </div>
        {proof ? (
          <>
            <div className="mt-4 space-y-2">
              <ProofRow
                label={L('VDS payable', 'প্রদেয় ভিডিএস')}
                gl={`${proof.taxes.VDS.glBdt} BDT`}
                subledger={`${proof.taxes.VDS.pendingBdt} BDT pending`}
                difference={`${proof.taxes.VDS.differenceBdt} BDT`}
                agrees={proof.taxes.VDS.agrees}
              />
              <ProofRow
                label={L('TDS payable', 'প্রদেয় টিডিএস')}
                gl={`${proof.taxes.TDS.glBdt} BDT`}
                subledger={`${proof.taxes.TDS.pendingBdt} BDT pending`}
                difference={`${proof.taxes.TDS.differenceBdt} BDT`}
                agrees={proof.taxes.TDS.agrees}
              />
              <ProofRow
                label={L('Reverse-charge VAT payable', 'প্রদেয় রিভার্স-চার্জ ভ্যাট')}
                gl={`${proof.taxes.REVERSE_CHARGE.glBdt} BDT`}
                subledger={`${proof.taxes.REVERSE_CHARGE.pendingBdt} BDT pending`}
                difference={`${proof.taxes.REVERSE_CHARGE.differenceBdt} BDT`}
                agrees={proof.taxes.REVERSE_CHARGE.agrees}
              />
              <ProofRow
                label={L('Treasury deposit register', 'ট্রেজারি জমা রেজিস্টার')}
                gl={`${proof.challans.postedBdt} BDT posted`}
                subledger={`${proof.challans.depositedLiabilityBdt} BDT liabilities in posted challans`}
                difference={`${proof.challans.differenceBdt} BDT`}
                agrees={proof.challans.agrees}
              />
            </div>
            <div className="mt-4 grid gap-2 text-[13px] sm:grid-cols-3">
              <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2">
                <p className="text-[12px] text-ink-400">{L('Deposited liabilities', 'জমাকৃত দায়')}</p>
                <p className="mt-1 font-mono font-semibold text-ink-900">{proof.taxes.VDS.depositedBdt} VDS / {proof.taxes.TDS.depositedBdt} TDS</p>
              </div>
              <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2">
                <p className="text-[12px] text-ink-400">{L('Prepared certificates', 'প্রস্তুতকৃত প্রত্যয়নপত্র')}</p>
                <p className="mt-1 text-ink-900">{proof.certificates.draftCount} · <span className="font-mono">{proof.certificates.draftBdt} BDT tax</span></p>
              </div>
              <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2">
                <p className="text-[12px] text-ink-400">{L('Certificate status', 'প্রত্যয়নপত্রের অবস্থা')}</p>
                <p className="mt-1 flex items-center gap-1.5 text-ink-900">
                  <ShieldCheck size={14} className="text-ql-accent" />
                  {/^[A-Z0-9_]+$/.test(proof.certificates.label) ? humanizeEnumLabel(proof.certificates.label, locale) : proof.certificates.label}
                </p>
              </div>
            </div>
            <p className="mt-3 text-[12px] leading-relaxed text-ink-400">
              {L(
                'Compares current pending liabilities with general ledger control balances as of the selected date. Settled items clear upon challan posting, and any variance is surfaced directly.',
                'নির্বাচিত তারিখে অপেক্ষমাণ দায় এবং সাধারণ খতিয়ান কন্ট্রোল ব্যালেন্স তুলনা করে। চালান পোস্ট হলে দায় সমন্বয় হয় এবং কোনো পার্থক্য থাকলে তা সরাসরি প্রদর্শিত হয়।',
              )}
            </p>
          </>
        ) : null}
      </SectionCard>
    </div>
  );
}

function formatPoisha(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / 100n;
  const fraction = absolute % 100n;
  return `${negative ? '-' : ''}${whole.toString()}.${fraction.toString().padStart(2, '0')}`;
}
