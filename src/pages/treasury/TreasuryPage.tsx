import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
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
import { bdtToPoisha } from '../../core/money';
import { useAuth } from '../../auth/AuthContext';
import type { AuthCompany } from '../../auth/types';
import { usePreferences } from '../../preferences/AppPreferences';
import { humanizeEnumLabel, type WorkstationLocale } from '../../components/ui/WorkstationVisuals';
import { Dialog } from '../../components/ui/Dialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { setupApi, type BankAccount, type CompanyProfile } from '../../setup/api';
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
import { EmptyState, ProofRow, formatDate, newKey, oneYearAgoIso, ratePercent, todayIso } from '../purchases/purchasesUi';

type TabKey = 'PENDING' | 'CHALLANS' | 'CERTIFICATES';
type PendingSubView = 'LIABILITIES' | 'SUMMARY';
type ChallanSubView = 'REGISTER' | 'PROOF';

function parseBdtToPoishaSafe(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!trimmed) return 0n;
  try {
    return bdtToPoisha(trimmed);
  } catch {
    return null;
  }
}

function TreasurySection({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="ql-apple-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ql-ink">{title}</h2>
          {subtitle ? <p className="mt-1 text-[13px] text-ql-ink-muted">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function TableLoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2 py-2" aria-busy="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="ql-skeleton h-10 w-full" />
      ))}
    </div>
  );
}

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
  const { locale } = usePreferences();
  const activeCompany = auth.activeCompany;
  const companyId = activeCompany?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [tab, setTab] = useState<TabKey>('PENDING');
  const [pendingView, setPendingView] = useState<PendingSubView>('LIABILITIES');
  const [challanView, setChallanView] = useState<ChallanSubView>('REGISTER');
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canReverse = auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL');
  const canApprove = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');
  const canView = auth.hasCompanyPermission('VIEW_REPORTS');

  const loadRefs = useCallback(async () => {
    if (!companyId) return;
    try {
      const [bankRes, profileRes] = await Promise.all([
        setupApi.bankAccounts(companyId),
        setupApi.profile(companyId).catch(() => null),
      ]);
      setBanks(bankRes.bankAccounts.filter((bank) => bank.status === 'ACTIVE'));
      setCompanyProfile(profileRes?.company ?? null);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  }, [companyId]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  const tabs: Array<{ key: TabKey; step: number; en: string; bn: string; icon: typeof Landmark }> = [
    { key: 'PENDING', step: 1, en: 'Pending VDS/TDS', bn: 'অপেক্ষমাণ ভিডিএস/টিডিএস', icon: FileClock },
    { key: 'CHALLANS', step: 2, en: 'A-Challan', bn: 'এ-চালান', icon: Landmark },
    { key: 'CERTIFICATES', step: 3, en: 'Mushak 6.6', bn: 'মূসক ৬.৬', icon: FileCheck2 },
  ];

  if (!companyId) {
    return (
      <section className="ql-card rounded-ql-card mx-auto mt-6 max-w-3xl p-6">
        <h2 className="text-[22px] font-semibold text-ql-ink">{L('No company selected', 'কোনো কোম্পানি নির্বাচিত নেই')}</h2>
        <p className="mt-2 text-[14px] text-ql-ink-muted">
          {L('Choose a company before working with treasury challans.', 'ট্রেজারি চালানের কাজ করার আগে একটি কোম্পানি নির্বাচন করুন।')}
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={L('Treasury, A-Challan & Mushak 6.6', 'ট্রেজারি, এ-চালান ও মূসক ৬.৬')}
        description={L(
          'Batch withheld VDS/TDS liabilities, deposit A-Challans and issue Mushak 6.6 certificates.',
          'কর্তিত ভিডিএস/টিডিএস দায় ব্যাচ করুন, এ-চালান জমা দিন এবং মূসক ৬.৬ সনদ ইস্যু করুন।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-neutral">
              <ShieldCheck size={13} aria-hidden="true" /> {L('A-Challan & Mushak 6.6', 'এ-চালান ও মূসক ৬.৬')}
            </span>
            <span className="ql-badge ql-badge-success">
              <CheckCircle2 size={13} aria-hidden="true" /> {L('A-Challan Code 1/1141/0010/0311', 'এ-চালান কোড ১/১১৪১/০০১০/০৩১১')}
            </span>
          </>
        }
      />

      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <nav className="ql-tab-bar" aria-label={L('Treasury pipeline', 'ট্রেজারি ধাপসমূহ')}>
        {tabs.map((entry, idx) => {
          const Icon = entry.icon;
          const active = tab === entry.key;
          return (
            <div key={entry.key} className="inline-flex items-center">
              {idx > 0 ? <span aria-hidden="true" className="mx-1 text-xs font-semibold text-ql-ink-subtle">→</span> : null}
              <button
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
                <span className={`ql-num inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${active ? 'bg-ql-accent text-ql-accent-ink' : 'bg-ql-surface-muted text-ql-ink-muted'}`}>
                  {entry.step}
                </span>
                <Icon size={15} aria-hidden="true" className={active ? 'text-ql-accent' : 'text-ql-ink-muted'} />
                {L(entry.en, entry.bn)}
              </button>
            </div>
          );
        })}
      </nav>

      {tab === 'PENDING' ? (
        <div className="space-y-4">
          <div className="ql-seg flex-wrap" role="tablist" aria-label={L('Pending VDS/TDS views', 'অপেক্ষমাণ ভিডিএস/টিডিএস দৃশ্য')}>
            <button
              type="button"
              role="tab"
              aria-selected={pendingView === 'LIABILITIES'}
              data-active={pendingView === 'LIABILITIES'}
              onClick={() => setPendingView('LIABILITIES')}
              className="ql-seg-item text-xs"
            >
              {L('Pending Liabilities & Batch', 'অপেক্ষমাণ দায় ও ব্যাচ')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={pendingView === 'SUMMARY'}
              data-active={pendingView === 'SUMMARY'}
              onClick={() => setPendingView('SUMMARY')}
              className="ql-seg-item text-xs"
            >
              {L('Monthly & Quarterly Summary', 'মাসিক ও ত্রৈমাসিক সারসংক্ষেপ')}
            </button>
          </div>
          {pendingView === 'LIABILITIES' ? (
            <PendingChallansPanel
              companyId={companyId}
              banks={banks}
              canPost={canPost}
              canView={canView}
              onBusy={setBusy}
              busy={busy}
              onError={setError}
              onNotice={setNotice}
              onOpenSummary={() => setPendingView('SUMMARY')}
              onDeposited={(challan) => {
                setTab('CHALLANS');
                setChallanView('REGISTER');
                setNotice(
                  L(
                    `Treasury challan ${challan.challanNumber} posted. ${challan.items.length} liabilities marked as Deposited.`,
                    `ট্রেজারি চালান ${challan.challanNumber} পোস্ট হয়েছে। ${challan.items.length}টি দায় জমাকৃত হিসেবে চিহ্নিত হয়েছে।`,
                  ),
                );
              }}
            />
          ) : (
            <ChallanSummaryPanel companyId={companyId} canView={canView} onError={setError} />
          )}
        </div>
      ) : null}
      {tab === 'CHALLANS' ? (
        <div className="space-y-4">
          <div className="ql-seg flex-wrap" role="tablist" aria-label={L('A-Challan views', 'এ-চালান দৃশ্য')}>
            <button
              type="button"
              role="tab"
              aria-selected={challanView === 'REGISTER'}
              data-active={challanView === 'REGISTER'}
              onClick={() => setChallanView('REGISTER')}
              className="ql-seg-item text-xs"
            >
              {L('Deposit Register', 'জমা রেজিস্টার')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={challanView === 'PROOF'}
              data-active={challanView === 'PROOF'}
              onClick={() => setChallanView('PROOF')}
              className="ql-seg-item text-xs"
            >
              {L('GL Control Proof', 'জিএল নিয়ন্ত্রণ মিলকরণ')}
            </button>
          </div>
          {challanView === 'REGISTER' ? (
            <ChallansPanel
              companyId={companyId}
              canReverse={canReverse}
              onBusy={setBusy}
              busy={busy}
              onError={setError}
              onNotice={setNotice}
            />
          ) : (
            <ProofPanel companyId={companyId} canView={canView} onError={setError} />
          )}
        </div>
      ) : null}
      {tab === 'CERTIFICATES' ? (
        <CertificatesPanel
          companyId={companyId}
          activeCompany={activeCompany}
          companyProfile={companyProfile}
          canApprove={canApprove}
          onBusy={setBusy}
          busy={busy}
          onError={setError}
          onNotice={setNotice}
        />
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
    return <Notice message={L('You do not have permission to view the treasury liability register.', 'ট্রেজারি দায় রেজিস্টার দেখার অনুমতি আপনার নেই।')} tone="warning" />;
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
              <p className="text-xs font-medium text-ql-ink-muted">{L('Pending Treasury Tax', 'অপেক্ষমাণ ট্রেজারি কর')}</p>
              <p className="ql-num mt-1.5 text-[21px] font-semibold tracking-tight text-ql-warning">{money(pendingTotalPoisha)}</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-warning-soft text-ql-warning" aria-hidden="true">
              <FileClock size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">{L(`${pendingRowCount} unsettled withholding item(s)`, `${pendingRowCount}টি অজমাকৃত উৎসে কর আইটেম`)}</p>
        </article>
        <article className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">{L('Selected for TR-6', 'টিআর-৬ এর জন্য নির্বাচিত')}</p>
              <p className="ql-num mt-1.5 text-[21px] font-semibold tracking-tight text-ql-accent">{money(total)}</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent" aria-hidden="true">
              <Landmark size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">{L(`${selected.length} item(s) batched`, `${selected.length}টি আইটেম বাছাইকৃত`)}</p>
        </article>
        <article className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">{L('Deposited in view', 'জমাকৃত পরিমাণ')}</p>
              <p className="ql-num mt-1.5 text-[21px] font-semibold tracking-tight text-ql-success">{money(depositedTotalPoisha)}</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent" aria-hidden="true">
              <CheckCircle2 size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">{L('Cleared against posted challans', 'পোস্টকৃত চালানে নিষ্পত্তি')}</p>
        </article>
        <article className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">{L('Register records', 'মোট রেকর্ড')}</p>
              <p className="ql-num mt-1.5 text-[21px] font-semibold tracking-tight text-ql-ink">{entries.length}</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand" aria-hidden="true">
              <Banknote size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">{L('Filtered VDS / TDS / RC rows', 'ফিল্টারকৃত ভিডিএস / টিডিএস সারি')}</p>
        </article>
      </div>

      <TreasurySection
        title={L('Pending withholding liabilities', 'অপেক্ষমাণ উৎসে কর দায়')}
        subtitle={L('From posted supplier payments and reverse-charge bills', 'পোস্টকৃত সরবরাহকারী পরিশোধ ও রিভার্স-চার্জ বিল থেকে')}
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
            <select className={INPUT_CLASS} value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="PENDING">{humanizeEnumLabel('PENDING', locale)}</option>
              <option value="DEPOSITED">{humanizeEnumLabel('DEPOSITED', locale)}</option>
              <option value="REVERSED">{humanizeEnumLabel('REVERSED', locale)}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Tax type', 'করের ধরন')}</span>
            <select className={INPUT_CLASS} value={taxType} onChange={(event) => setTaxType(event.target.value as typeof taxType)}>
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
              hint={L('Liabilities appear automatically after supplier payments with VDS/TDS or reverse-charge bills are posted.', 'ভিডিএস/টিডিএসসহ সরবরাহকারী পরিশোধ বা রিভার্স-চার্জ বিল পোস্ট হলে দায় স্বয়ংক্রিয়ভাবে এখানে দেখা যাবে।')}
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
                    <th scope="col" className="text-right">{L('Base', 'ভিত্তি')}</th>
                    <th scope="col" className="text-right">{L('Rate', 'হার')}</th>
                    <th scope="col" className="text-right">{L('Amount', 'পরিমাণ')}</th>
                    <th scope="col">{L('Economic code', 'অর্থনৈতিক কোড')}</th>
                    <th scope="col">{L('Status', 'অবস্থা')}</th>
                    <th scope="col" className="text-right">{L('Mushak 6.6', 'মূসক ৬.৬')}</th>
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
                          {entry.supplierInvoiceNo ? <span className="block ql-num text-[12px] text-ql-ink-muted">{entry.supplierInvoiceNo}</span> : null}
                        </td>
                        <td className="ql-num text-right">{money(BigInt(entry.basePoisha || '0'), { symbol: false })}</td>
                        <td className="ql-num text-right">{ratePercent(entry.rateBps)}</td>
                        <td className="ql-num text-right font-semibold">{money(BigInt(entry.amountPoisha || '0'), { symbol: false })}</td>
                        <td>
                          <input
                            className="ql-input min-h-9 w-[150px] ql-num text-[13px]"
                            value={codes[entry.id] ?? ''}
                            maxLength={32}
                            disabled={!selectable || !canPost}
                            onChange={(event) => setCodes((current) => ({ ...current, [entry.id]: event.target.value }))}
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

      {canPost ? (
        <TreasurySection
          title={L('Prepare treasury challan deposit', 'ট্রেজারি চালান জমা প্রস্তুত করুন')}
          subtitle={L('Select pending liabilities with Economic Codes to record an A-Challan deposit', 'এ-চালান জমা রেকর্ড করতে অর্থনৈতিক কোডসহ অপেক্ষমাণ দায় নির্বাচন করুন')}
        >
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Deposit date', 'জমার তারিখ')}</span>
              <input type="date" className={INPUT_CLASS} value={depositDate} onChange={(event) => setDepositDate(event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Bank or cash account', 'ব্যাংক বা নগদ হিসাব')}</span>
              <select className={INPUT_CLASS} value={bankAccountId} onChange={(event) => setBankAccountId(event.target.value)}>
                <option value="">{L('Choose account', 'হিসাব নির্বাচন করুন')}</option>
                {banks.map((bank) => (
                  <option key={bank.id} value={bank.id}>{bank.name} · {humanizeEnumLabel(bank.kind, locale)}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Bank branch', 'ব্যাংক শাখা')}</span>
              <input className={INPUT_CLASS} value={bankBranch} maxLength={200} onChange={(event) => setBankBranch(event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Deposit reference', 'জমার রেফারেন্স')}</span>
              <input className={INPUT_CLASS} value={depositReference} maxLength={200} onChange={(event) => setDepositReference(event.target.value)} placeholder={L('Bank slip / A-Challan reference', 'ব্যাংক স্লিপ / এ-চালান রেফারেন্স')} />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Evidence reference', 'প্রমাণ রেফারেন্স')}</span>
              <input className={INPUT_CLASS} value={evidenceReference} maxLength={500} onChange={(event) => setEvidenceReference(event.target.value)} placeholder={L('Evidence file / acknowledgement reference', 'প্রমাণ ফাইল / স্বীকৃতি রেফারেন্স')} />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-ql-ink-muted">
              {L(`${selected.length} selected`, `${selected.length}টি নির্বাচিত`)} · {L('Total', 'মোট')}{' '}
              <span className="ql-num font-semibold text-ql-ink">{money(total)}</span>
            </p>
            <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || selected.length === 0} onClick={() => void deposit()}>
              <Banknote size={15} aria-hidden="true" /> {busy ? L('Posting…', 'পোস্ট হচ্ছে…') : L('Post treasury challan', 'ট্রেজারি চালান পোস্ট করুন')}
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

function ChallanSummaryPanel({
  companyId,
  canView,
  onError,
}: {
  companyId: string;
  canView: boolean;
  onError: (value: string | null) => void;
}) {
  const { locale, money } = usePreferences();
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
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-ql-ink-muted">
                {L('Taxable Base', 'করযোগ্য ভিত্তি')}
              </p>
              <p className="ql-num mt-1.5 text-[20px] font-bold tracking-tight text-ql-ink">{money(kpis.totalBase)}</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand" aria-hidden="true">
              <Banknote size={17} />
            </span>
          </div>
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {L(`${kpis.itemCount} withholding entries`, `${kpis.itemCount}টি উৎসে কর এন্ট্রি`)}
          </p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-ql-ink-muted">
                {L('Total Tax Withheld', 'মোট কর্তিত কর')}
              </p>
              <p className="ql-num mt-1.5 text-[20px] font-bold tracking-tight text-ql-ink">{money(kpis.totalTax)}</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent" aria-hidden="true">
              <Landmark size={17} />
            </span>
          </div>
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {L(`${kpis.econCount} Economic Codes active`, `${kpis.econCount}টি সক্রিয় অর্থনৈতিক কোড`)}
          </p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-ql-warning">
                {L('Pending Deposit', 'জমার অপেক্ষায়')}
              </p>
              <p className="ql-num mt-1.5 text-[20px] font-bold tracking-tight text-ql-warning">
                {money(kpis.pendingTax)}
              </p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-warning-soft text-ql-warning" aria-hidden="true">
              <FileClock size={17} />
            </span>
          </div>
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {L('Ready for A-Challan / TR-6 batching', 'এ-চালান / টিআর-৬ ব্যাচিংয়ের জন্য প্রস্তুত')}
          </p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-ql-success">
                {L('Deposited via Challans', 'চালানের মাধ্যমে জমাকৃত')}
              </p>
              <p className="ql-num mt-1.5 text-[20px] font-bold tracking-tight text-ql-success">
                {money(kpis.depositedTax)}
              </p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent" aria-hidden="true">
              <CheckCircle2 size={17} />
            </span>
          </div>
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {L('Cleared to treasury accounts', 'ট্রেজারি হিসাবে জমাকৃত')}
          </p>
        </div>
      </div>

      <TreasurySection
        title={L('Monthly & Quarterly Challan Summary', 'মাসিক ও ত্রৈমাসিক চালান সারসংক্ষেপ')}
        subtitle={L('Economic Code batching across Bangladesh Fiscal Quarters (Q1–Q4)', 'বাংলাদেশ অর্থবছরের ত্রৈমাসিক (Q1–Q4) ও অর্থনৈতিক কোড অনুযায়ী এ-চালান ব্যাচিং')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
              disabled={buckets.length === 0}
              onClick={exportBatchSummaryCsv}
            >
              <Download size={15} aria-hidden="true" /> {L('Export Challan Summary CSV', 'চালান সারসংক্ষেপ সিএসভি ডাউনলোড')}
            </button>
            <button
              type="button"
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
              disabled={filtered.length === 0}
              onClick={() => exportItemsCsv(filtered, 'a-challan-itemized-schedule')}
            >
              <Download size={15} aria-hidden="true" /> {L('Export Detailed Schedule CSV', 'বিস্তারিত তালিকা সিএসভি')}
            </button>
            <button type="button" className="ql-btn ql-btn-ghost min-h-10 text-[13px]" onClick={() => void load()}>
              <RefreshCw size={15} aria-hidden="true" /> {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        }
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">{L('Grouping period', 'বিভাজন ধরন')}</span>
            <div className="ql-seg">
              <button
                type="button"
                className="ql-seg-item"
                data-active={grouping === 'MONTHLY'}
                onClick={() => setGrouping('MONTHLY')}
              >
                {L('Monthly', 'মাসিক')}
              </button>
              <button
                type="button"
                className="ql-seg-item"
                data-active={grouping === 'QUARTERLY'}
                onClick={() => setGrouping('QUARTERLY')}
              >
                {L('Fiscal Quarter (Q1–Q4)', 'অর্থবছরের ত্রৈমাসিক (Q1–Q4)')}
              </button>
            </div>
          </div>

          <div className="grid flex-1 gap-2 sm:max-w-2xl sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Fiscal year', 'অর্থবছর')}</span>
              <select className={INPUT_CLASS} value={fiscalYearFilter} onChange={(e) => setFiscalYearFilter(e.target.value)}>
                <option value="ALL">{L('All fiscal years', 'সকল অর্থবছর')}</option>
                {fiscalYears.map((fy) => (
                  <option key={fy} value={fy}>FY {fy}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Liability status', 'দায়ের অবস্থা')}</span>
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
              <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Tax type', 'করের ধরন')}</span>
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

        <div className="mt-4">
          {loading ? (
            <TableLoadingSkeleton rows={4} />
          ) : buckets.length === 0 ? (
            <EmptyState
              title={L('No withholding liabilities in selected filters', 'নির্বাচিত ফিল্টারে কোনো উৎসে কর দায় নেই')}
              hint={L('Post supplier bills or payments with VDS/TDS, or widen your fiscal year and status filters.', 'ভিডিএস/টিডিএসসহ বিল বা পরিশোধ পোস্ট করুন অথবা ফিল্টার পরিবর্তন করুন।')}
            />
          ) : (
            <DataTableContainer>
              <table className="ql-table min-w-[980px]">
                <caption className="sr-only">{L('Monthly and quarterly treasury challan summary', 'মাসিক ও ত্রৈমাসিক ট্রেজারি চালান সারসংক্ষেপ')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{grouping === 'MONTHLY' ? L('Month', 'মাস') : L('Fiscal Quarter', 'অর্থবছরের ত্রৈমাসিক')}</th>
                    <th scope="col">{L('Tax Type', 'করের ধরন')}</th>
                    <th scope="col">{L('Economic Code', 'অর্থনৈতিক কোড')}</th>
                    <th scope="col" className="text-right">{L('Items', 'সংখ্যা')}</th>
                    <th scope="col" className="text-right">{L('Base Amount', 'ভিত্তিমূল্য')}</th>
                    <th scope="col" className="text-right">{L('Tax Withheld', 'কর্তিত কর')}</th>
                    <th scope="col" className="text-right">{L('Pending', 'অপেক্ষমাণ')}</th>
                    <th scope="col" className="text-right">{L('Deposited', 'জমাকৃত')}</th>
                    <th scope="col" className="text-right">{L('Batch CSV', 'ব্যাচ সিএসভি')}</th>
                  </tr>
                </thead>
                <tbody>
                  {buckets.map((bucket) => (
                    <tr key={bucket.key}>
                      <td className="font-semibold text-ql-ink">
                        {L(bucket.periodLabelEn, bucket.periodLabelBn)}
                      </td>
                      <td className="text-ql-ink-muted">{taxLabel(bucket.taxType, locale)}</td>
                      <td className="ql-num">
                        {bucket.economicCode === 'UNASSIGNED' ? (
                          <span className="ql-badge ql-badge-warn">{L('Code needed', 'কোড প্রয়োজন')}</span>
                        ) : (
                          <span className="ql-badge ql-badge-neutral ql-num">{bucket.economicCode}</span>
                        )}
                      </td>
                      <td className="ql-num text-right">{bucket.count}</td>
                      <td className="ql-num text-right">{money(bucket.basePoisha, { symbol: false })}</td>
                      <td className="ql-num text-right font-semibold text-ql-ink">{money(bucket.taxPoisha, { symbol: false })}</td>
                      <td className="ql-num text-right text-ql-warning">
                        {money(bucket.pendingPoisha, { symbol: false })}
                      </td>
                      <td className="ql-num text-right text-ql-success">
                        {money(bucket.depositedPoisha, { symbol: false })}
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          className="ql-btn ql-btn-ghost min-h-9 px-2.5 text-[12px]"
                          onClick={() =>
                            exportItemsCsv(
                              bucket.items,
                              `a-challan-${bucket.periodSort}-${bucket.taxType.toLowerCase()}-${bucket.economicCode.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
                            )
                          }
                        >
                          <Download size={13} aria-hidden="true" /> CSV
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
      <TreasurySection
        title={L('Treasury deposit register', 'ট্রেজারি জমা রেজিস্টার')}
        subtitle={L('Posted A-Challans, bank evidence and linked withholding liabilities', 'পোস্টকৃত এ-চালান, ব্যাংক প্রমাণ এবং সংশ্লিষ্ট উৎসে কর দায়')}
        action={
          <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" /> {L('Refresh', 'রিফ্রেশ')}
          </button>
        }
      >
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Status', 'অবস্থা')}</span>
            <select className={INPUT_CLASS} value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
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
            <p className="text-[12px] text-ql-ink-muted">{L(`${entries.length} challans`, `${entries.length}টি চালান`)}</p>
          </div>
        </div>

        <div className="mt-4">
          {loading && entries.length === 0 ? (
            <TableLoadingSkeleton rows={4} />
          ) : entries.length === 0 ? (
            <EmptyState
              title={L('No treasury challans', 'কোনো ট্রেজারি চালান নেই')}
              hint={L('A posted deposit appears here with its journal, bank evidence and linked liabilities.', 'পোস্টকৃত জমার জার্নাল, ব্যাংক প্রমাণ ও সংশ্লিষ্ট দায় এখানে দেখা যাবে।')}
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
                    <th scope="col" className="text-right">{L('Total', 'মোট')}</th>
                    <th scope="col" className="text-right">{L('Items', 'আইটেম')}</th>
                    <th scope="col">{L('Journal', 'জার্নাল')}</th>
                    <th scope="col">{L('Status', 'অবস্থা')}</th>
                    <th scope="col" className="text-right">{L('Action', 'কার্যক্রম')}</th>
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
                        <button type="button" className="ql-btn ql-btn-ghost min-h-9 text-[12px]" onClick={() => setSelected(entry)}>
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
                    <th scope="col" className="text-right">{L('Amount', 'পরিমাণ')}</th>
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
                      <td className="ql-num text-ql-ink-muted">{item.certificateNumber ?? L('Not linked', 'সংযুক্ত নয়')}</td>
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
                <button type="button" className="ql-btn ql-btn-secondary mt-3 min-h-11 text-[13px]" onClick={() => setReverseOpen(true)}>
                  <RotateCcw size={15} aria-hidden="true" /> {L('Reverse deposit', 'জমা রিভার্স করুন')}
                </button>
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Reversal date', 'রিভার্সাল তারিখ')}</span>
                    <input type="date" className={INPUT_CLASS} value={reverseDate} onChange={(event) => setReverseDate(event.target.value)} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Reason', 'কারণ')}</span>
                    <input className={INPUT_CLASS} value={reverseReason} maxLength={500} onChange={(event) => setReverseReason(event.target.value)} />
                  </label>
                  <div className="flex gap-2 sm:col-span-2">
                    <button type="button" className="ql-btn ql-btn-danger min-h-11 text-[13px]" disabled={busy || reverseReason.trim().length < 3} onClick={() => void reverse()}>
                      <XCircle size={15} aria-hidden="true" /> {busy ? L('Reversing…', 'রিভার্স হচ্ছে…') : L('Confirm reversal', 'রিভার্স নিশ্চিত করুন')}
                    </button>
                    <button type="button" className="ql-btn ql-btn-ghost min-h-11 text-[13px]" onClick={() => setReverseOpen(false)}>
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

function CertificatesPanel({
  companyId,
  activeCompany,
  companyProfile,
  canApprove,
  busy,
  onBusy,
  onError,
  onNotice,
}: {
  companyId: string;
  activeCompany: AuthCompany | null;
  companyProfile: CompanyProfile | null;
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
    const basePoisha = parseBdtToPoishaSafe(customerBaseBdt);
    const taxPoisha = parseBdtToPoishaSafe(customerTaxBdt);
    if (basePoisha === null || basePoisha < 0n || taxPoisha === null || taxPoisha <= 0n) {
      onError(L('Enter valid BDT amounts for taxable base and withheld VDS.', 'করযোগ্য ভিত্তি এবং কর্তিত ভিডিএস-এর জন্য বৈধ টাকার পরিমাণ লিখুন।'));
      return;
    }
    onBusy(true);
    onError(null);
    try {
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
      onNotice(
        L(
          'Customer Mushak 6.6 certificate recorded successfully. Linked to Mushak 9.1 Note 29 decreasing adjustment.',
          'গ্রাহকের মূসক ৬.৬ সনদ সফলভাবে রেকর্ড করা হয়েছে। মূসক ৯.১ নোট ২৯ হ্রাসকারী সমন্বয়ের সাথে সংযুক্ত হয়েছে।',
        ),
      );
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      onBusy(false);
    }
  };

  const deductionCompanyName =
    companyProfile?.legalName?.trim() ||
    activeCompany?.legalName?.trim() ||
    L('Active company profile unavailable', 'সক্রিয় কোম্পানির প্রোফাইল অনুপলব্ধ');
  const deductionCompanyBin = companyProfile?.bin?.trim() || activeCompany?.bin?.trim() || '—';
  const deductionCompanyAddress =
    companyProfile?.address?.trim() ||
    L('Address not configured in Company Profile', 'কোম্পানি প্রোফাইলে ঠিকানা নির্ধারিত নেই');

  return (
    <div className="space-y-4">
      <TreasurySection
        title={L('Withholding certificates', 'উৎসে কর প্রত্যয়নপত্র')}
        subtitle={L('Prepared from settled VDS & TDS deposits and customer Note 29 records', 'জমাকৃত ভিডিএস ও টিডিএস চালান এবং গ্রাহক নোট ২৯ রেকর্ড থেকে প্রস্তুত')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="ql-btn ql-btn-primary min-h-11 text-[13px]"
              onClick={() => setCustomerModalOpen(true)}
            >
              <Plus size={15} aria-hidden="true" /> {L('Record Customer Mushak 6.6 (Note 29)', 'গ্রাহক মূসক ৬.৬ রেকর্ড করুন (নোট ২৯)')}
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
            <select className={INPUT_CLASS} value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="DRAFT">{humanizeEnumLabel('DRAFT', locale)}</option>
              <option value="CANCELLED">{humanizeEnumLabel('CANCELLED', locale)}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Type', 'ধরন')}</span>
            <select className={INPUT_CLASS} value={type} onChange={(event) => setType(event.target.value as typeof type)}>
              <option value="">{L('All', 'সবগুলো')}</option>
              <option value="VDS">{taxLabel('VDS', locale)}</option>
              <option value="TDS">{taxLabel('TDS', locale)}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Direction', 'দিক')}</span>
            <select className={INPUT_CLASS} value={direction} onChange={(event) => setDirection(event.target.value as typeof direction)}>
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
              hint={L('Certificates appear when VDS or TDS liabilities are deposited, or when you record a customer Mushak 6.6 deduction under Note 29.', 'ভিডিএস বা টিডিএস দায় জমা হলে অথবা নোট ২৯ এর অধীনে গ্রাহকের মূসক ৬.৬ সনদ রেকর্ড করলে তা এখানে দেখা যাবে।')}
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
                    <th scope="col" className="text-right">{L('Base', 'ভিত্তি')}</th>
                    <th scope="col" className="text-right">{L('Tax', 'কর')}</th>
                    <th scope="col">{L('Status', 'অবস্থা')}</th>
                    <th scope="col" className="text-right">{L('Action', 'কার্যক্রম')}</th>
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
                        {entry.challanNumber ? <span className="block ql-num text-[12px] text-ql-ink-muted">{entry.challanNumber}</span> : null}
                      </td>
                      <td className="ql-num text-ql-ink-muted">{formatDate(entry.certificateDate)}</td>
                      <td className="ql-num text-right">{money(BigInt(entry.basePoisha || '0'), { symbol: false })}</td>
                      <td className="ql-num text-right font-semibold">{money(BigInt(entry.taxPoisha || '0'), { symbol: false })}</td>
                      <td>
                        {statusChip(entry.status, locale)}
                      </td>
                      <td className="text-right">
                        <button type="button" className="ql-btn ql-btn-ghost min-h-9 text-[12px]" onClick={() => { setSelected(entry); setReason(''); setEvidence(''); }}>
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
          title={`${L('Certificate', 'প্রত্যয়নপত্র')} ${selected.certificateNumber}`}
          subtitle={`${selected.certificateType} · ${humanizeEnumLabel(selected.direction, locale)} · ${selected.partyNameEn}`}
          action={
            <div className="flex items-center gap-2">
              {statusChip(selected.status, locale)}
              <button
                type="button"
                className="ql-btn ql-btn-secondary min-h-10 px-3 text-[12px]"
                onClick={() => setPrintModalOpen(true)}
              >
                <Printer size={14} aria-hidden="true" /> {L('Mushak 6.6 Preview', 'মূসক ৬.৬ প্রিভিউ')}
              </button>
            </div>
          }
        >
          <div className="grid gap-2 text-[13px] sm:grid-cols-4">
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Source bill', 'উৎস বিল')}</p>
              <p className="ql-num mt-1 text-ql-ink">{selected.originalDocumentNo ?? '—'}</p>
            </div>
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Payment', 'পরিশোধ')}</p>
              <p className="ql-num mt-1 text-ql-ink">{selected.paymentNumber ?? '—'}</p>
            </div>
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Base', 'ভিত্তি')}</p>
              <p className="ql-num mt-1 text-ql-ink">{money(BigInt(selected.basePoisha || '0'))}</p>
            </div>
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
              <p className="text-[12px] text-ql-ink-muted">{L('Tax', 'কর')}</p>
              <p className="ql-num mt-1 font-semibold text-ql-ink">{money(BigInt(selected.taxPoisha || '0'))}</p>
            </div>
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-ql-ink-muted">
            {L(
              'Prepared from the linked withholding liability. Cancellation or reissue appends an audit record while preserving the original entry.',
              'সংশ্লিষ্ট উৎসে কর দায় থেকে প্রস্তুত। বাতিল বা পুনঃইস্যু করলে পূর্বের এন্ট্রি অক্ষুণ্ণ রেখে অডিট রেকর্ড যুক্ত হয়।',
            )}
          </p>
          {canApprove && selected.status === 'DRAFT' ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Cancellation / reissue reason', 'বাতিল বা পুনঃইস্যুর কারণ')}</span>
                <input className={INPUT_CLASS} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Replacement evidence reference (optional)', 'প্রতিস্থাপন প্রমাণ রেফারেন্স (ঐচ্ছিক)')}</span>
                <input className={INPUT_CLASS} value={evidence} maxLength={500} onChange={(event) => setEvidence(event.target.value)} />
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" disabled={busy || reason.trim().length < 3} onClick={() => void cancel()}>
                  <XCircle size={15} aria-hidden="true" /> {L('Cancel draft', 'খসড়া বাতিল করুন')}
                </button>
                <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || reason.trim().length < 3} onClick={() => void reissue()}>
                  <FileCheck2 size={15} aria-hidden="true" /> {L('Cancel and reissue draft', 'বাতিল করে নতুন খসড়া ইস্যু করুন')}
                </button>
              </div>
            </div>
          ) : null}
          {selected.status === 'CANCELLED' && canApprove && selected.challanId ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Reissue reason', 'পুনঃইস্যুর কারণ')}</span>
                <input className={INPUT_CLASS} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
              </label>
              <div className="flex items-end">
                <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || reason.trim().length < 3} onClick={() => void reissue()}>
                  <FileCheck2 size={15} aria-hidden="true" /> {L('Reissue draft', 'পুনঃইস্যু করুন')}
                </button>
              </div>
            </div>
          ) : null}
        </TreasurySection>
      ) : null}

      <Dialog
        open={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        size="md"
        title={L('Record Customer Mushak 6.6 Certificate', 'গ্রাহকের মূসক ৬.৬ সনদ রেকর্ড করুন')}
        description={L(
          'Record the VDS certificate issued by your customer upon payment. This backs your decreasing adjustment claim in Note 29 of the Mushak 9.1 VAT Return.',
          'পরিশোধের সময় গ্রাহক কর্তৃক ইস্যুকৃত ভিডিএস সনদ রেকর্ড করুন। এটি মূসক ৯.১ রিটার্নের নোট ২৯ হ্রাসকারী সমন্বয়ের ভিত্তি হিসেবে কাজ করে।',
        )}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCustomerModalOpen(false)}
              className="ql-btn ql-btn-ghost min-h-10 text-[13px]"
            >
              {L('Cancel', 'বাতিল')}
            </button>
            <button
              type="button"
              disabled={busy || !customerPartyId || !customerCertNo.trim() || !customerTaxBdt}
              onClick={() => void handleRecordCustomer()}
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
            >
              {L('Save Certificate', 'সনদ সংরক্ষণ করুন')}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <p className="ql-badge ql-badge-neutral">{L('Mushak 9.1 Note 29', 'মূসক ৯.১ নোট ২৯')}</p>
          <label className="block">
            <span className="mb-1 block font-semibold text-ql-ink-muted">{L('Customer', 'গ্রাহক')}</span>
            <select
              className={INPUT_CLASS}
              value={customerPartyId}
              onChange={(e) => setCustomerPartyId(e.target.value)}
            >
              <option value="">{L('Select Customer', 'গ্রাহক নির্বাচন করুন')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.nameEn} {c.bin ? `(BIN: ${c.bin})` : ''}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block font-semibold text-ql-ink-muted">{L('Certificate #', 'সনদ নম্বর')}</span>
              <input
                className={`${INPUT_CLASS} ql-num`}
                placeholder="6.6/2026-27/00142"
                value={customerCertNo}
                onChange={(e) => setCustomerCertNo(e.target.value)}
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-ql-ink-muted">{L('Issue Date', 'ইস্যুর তারিখ')}</span>
              <input
                type="date"
                className={INPUT_CLASS}
                value={customerCertDate}
                onChange={(e) => setCustomerCertDate(e.target.value)}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block font-semibold text-ql-ink-muted">{L('Taxable Base (BDT)', 'করযোগ্য ভিত্তি (টাকা)')}</span>
              <input
                className={`${INPUT_CLASS} ql-num`}
                type="number"
                step="0.01"
                placeholder="0.00"
                value={customerBaseBdt}
                onChange={(e) => setCustomerBaseBdt(e.target.value)}
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-ql-ink-muted">{L('VDS Deducted (BDT)', 'কর্তিত ভিডিএস (টাকা)')}</span>
              <input
                className={`${INPUT_CLASS} ql-num`}
                type="number"
                step="0.01"
                placeholder="0.00"
                value={customerTaxBdt}
                onChange={(e) => setCustomerTaxBdt(e.target.value)}
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block font-semibold text-ql-ink-muted">{L('Scan / Evidence Reference', 'স্ক্যান / প্রমাণ রেফারেন্স')}</span>
            <input
              className={INPUT_CLASS}
              placeholder="evidence/customer-mushak66.pdf"
              value={customerEvidence}
              onChange={(e) => setCustomerEvidence(e.target.value)}
            />
          </label>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(printModalOpen && selected)}
        onClose={() => setPrintModalOpen(false)}
        size="xl"
        title={L('Mushak 6.6 Certificate Preview', 'মূসক ৬.৬ সনদ প্রিভিউ')}
        description={L('Statutory Certificate Preview · NBR Rule 40(1)(f)', 'বিধিবদ্ধ সনদ প্রিভিউ · এনবিআর বিধি ৪০(১)(চ)')}
        footer={
          <>
            <button
              type="button"
              onClick={() => setPrintModalOpen(false)}
              className="ql-btn ql-btn-ghost min-h-10 text-[13px]"
            >
              {L('Close', 'বন্ধ করুন')}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="ql-btn ql-btn-primary min-h-10 px-4 text-[13px]"
            >
              <Printer size={14} aria-hidden="true" /> {L('Print / Save PDF', 'প্রিন্ট / পিডিএফ')}
            </button>
          </>
        }
      >
        {selected ? (
          <div className="ql-print-sheet ql-mushak-paper space-y-6 rounded-ql-card border border-ql-border bg-white p-6 text-black sm:p-8">
            <style>{`
              @media print {
                #root { display: none !important; }
                .ql-print-sheet { border: 0 !important; box-shadow: none !important; padding: 0 !important; }
              }
            `}</style>
            <div className="space-y-1 text-center">
              <p className="text-[14px] font-semibold">গণপ্রজাতন্ত্রী বাংলাদেশ সরকার</p>
              <p className="text-[12px]">জাতীয় রাজস্ব বোর্ড</p>
              <h3 className="mt-2 text-[16px] font-bold">উৎসে কর কর্তন সনদপত্র</h3>
              <p className="text-[12px] text-neutral-700">[ বিধি ৪০ এর উপ-বিধি (১) এর দফা (চ) দ্রষ্টব্য ]</p>
              <p className="mt-1 ql-num text-[14px] font-bold text-neutral-900">মূসক-৬.৬</p>
            </div>

            <div className="flex flex-wrap justify-between gap-2 border-b border-neutral-300 pb-2 text-[12px]">
              <p>
                সনদপত্র নম্বর (Certificate No): <strong className="ql-num">{selected.certificateNumber}</strong>
              </p>
              <p>
                ইস্যুর তারিখ (Issue Date): <strong>{selected.certificateDate}</strong>
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 rounded-lg border border-neutral-300 bg-neutral-50 p-4 text-[12px] sm:grid-cols-2">
              <div>
                <p className="font-bold text-neutral-800">উৎসে কর কর্তনকারী কর্তৃপক্ষ (Deduction Authority):</p>
                <p className="mt-1 font-semibold">{deductionCompanyName}</p>
                <p className="text-neutral-700">
                  বিআইএন (BIN): <span className="ql-num">{deductionCompanyBin}</span>
                </p>
                <p className="text-neutral-700">ঠিকানা: {deductionCompanyAddress}</p>
              </div>
              <div>
                <p className="font-bold text-neutral-800">সরবরাহকারী / পক্ষ (Supplier / Party):</p>
                <p className="mt-1 font-semibold">{selected.partyNameEn}</p>
                <p className="text-neutral-700">
                  কোড (Code): <span className="ql-num">{selected.partyCode}</span>
                </p>
                <p className="text-neutral-700">দিক (Direction): {humanizeEnumLabel(selected.direction, locale)}</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border border-neutral-300 text-left text-[12px]">
                <caption className="sr-only">{L('Mushak 6.6 deduction details', 'মূসক ৬.৬ কর্তনের বিবরণ')}</caption>
                <thead className="border-b border-neutral-300 bg-neutral-100">
                  <tr>
                    <th scope="col" className="border-r border-neutral-300 p-2 text-center">ক্রমিক</th>
                    <th scope="col" className="border-r border-neutral-300 p-2">চালানপত্র / বিল নং</th>
                    <th scope="col" className="border-r border-neutral-300 p-2">তারিখ</th>
                    <th scope="col" className="border-r border-neutral-300 p-2 text-right">মূল্য (কর ব্যতীত)</th>
                    <th scope="col" className="border-r border-neutral-300 p-2 text-right">কর্তিত মূসক</th>
                    <th scope="col" className="p-2">ট্রেজারি চালান ও কোড</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border-r border-neutral-300 p-2 text-center">১</td>
                    <td className="border-r border-neutral-300 p-2 ql-num">
                      {selected.originalDocumentNo ?? selected.paymentNumber ?? '—'}
                    </td>
                    <td className="border-r border-neutral-300 p-2">{selected.certificateDate}</td>
                    <td className="ql-num ql-money border-r border-neutral-300 p-2 text-right font-semibold">
                      ৳{selected.baseBdt}
                    </td>
                    <td className="ql-num ql-money border-r border-neutral-300 p-2 text-right font-bold text-black">
                      ৳{selected.taxBdt}
                    </td>
                    <td className="p-2 ql-num text-[12px]">
                      {selected.challanNumber ? (
                        <div>
                          <strong>{selected.challanNumber}</strong>
                          <div className="text-neutral-700">1/1141/0010/0311</div>
                        </div>
                      ) : (
                        L('Pending Deposit', 'জমার অপেক্ষায়')
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="rounded border border-neutral-300 bg-neutral-50 p-3 text-[12px] text-neutral-800">
              <p>
                প্রত্যয়ন করা যাইতেছে যে, উপরোল্লিখিত বিলের বিপরীতে প্রযোজ্য মূসক আইন, ২০১২ এর ধারা ৪৯ অনুযায়ী নির্ধারিত হারে উৎসে কর কর্তনপূর্বক সরকারি ট্রেজারিতে জমা প্রদান করা হইয়াছে।
              </p>
            </div>

            <div className="flex justify-between pt-10 text-[12px]">
              <div className="text-center">
                <div className="w-44 border-t border-neutral-400 pt-1 font-semibold">প্রস্তুতকারী (Prepared By)</div>
                <div className="text-[12px] text-neutral-700">{selected.createdByName}</div>
              </div>
              <div className="text-center">
                <div className="w-44 border-t border-neutral-400 pt-1 font-semibold">দায়িত্বপ্রাপ্ত কর্মকর্তা (Officer)</div>
                <div className="text-[12px] text-neutral-700">সিলমোহর ও স্বাক্ষর</div>
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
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
      <TreasurySection
        title={L('Treasury control reconciliation', 'ট্রেজারি নিয়ন্ত্রণ মিলকরণ')}
        subtitle={L('Pending liabilities reconciled against VDS, TDS, and reverse-charge control accounts', 'অপেক্ষমাণ দায় এবং ভিডিএস, টিডিএস ও রিভার্স-চার্জ কন্ট্রোল হিসাবের মিলকরণ')}
        action={
          <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" /> {L('Refresh', 'রিফ্রেশ')}
          </button>
        }
      >
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('As-of date', 'হিসাবের তারিখ')}</span>
            <input type="date" className={INPUT_CLASS} value={asOf} onChange={(event) => setAsOf(event.target.value)} />
          </label>
          <div className="flex items-end">
            <p className="text-[12px] text-ql-ink-muted">
              {L('Outstanding liabilities reconciled to the general ledger.', 'অপেক্ষমাণ দায় সাধারণ খতিয়ানের সাথে মিলানো হয়েছে।')}
            </p>
          </div>
        </div>
        {loading && !proof ? (
          <div className="mt-4">
            <TableLoadingSkeleton rows={4} />
          </div>
        ) : proof ? (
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
              <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
                <p className="text-[12px] text-ql-ink-muted">{L('Deposited liabilities', 'জমাকৃত দায়')}</p>
                <p className="ql-num mt-1 font-semibold text-ql-ink">{proof.taxes.VDS.depositedBdt} VDS / {proof.taxes.TDS.depositedBdt} TDS</p>
              </div>
              <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
                <p className="text-[12px] text-ql-ink-muted">{L('Prepared certificates', 'প্রস্তুতকৃত প্রত্যয়নপত্র')}</p>
                <p className="ql-num mt-1 text-ql-ink">{proof.certificates.draftCount} · {proof.certificates.draftBdt} BDT tax</p>
              </div>
              <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2">
                <p className="text-[12px] text-ql-ink-muted">{L('Certificate status', 'প্রত্যয়নপত্রের অবস্থা')}</p>
                <p className="mt-1 flex items-center gap-1.5 text-ql-ink">
                  <ShieldCheck size={14} aria-hidden="true" className="text-ql-accent" />
                  {/^[A-Z0-9_]+$/.test(proof.certificates.label) ? humanizeEnumLabel(proof.certificates.label, locale) : proof.certificates.label}
                </p>
              </div>
            </div>
          </>
        ) : null}
      </TreasurySection>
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
