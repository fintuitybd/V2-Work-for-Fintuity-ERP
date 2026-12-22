import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, FileCheck2, FileClock, Landmark, ShieldCheck } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { setupApi } from '../../setup/api';
import { PageHeader } from '../../shell/PageHeader';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { CertificatesPanel } from './CertificatesPanel';
import { ChallanSummaryPanel } from './ChallanSummaryPanel';
import { ChallansPanel } from './ChallansPanel';
import { PendingChallansPanel } from './PendingChallansPanel';
import { ProofPanel } from './ProofPanel';

type TabKey = 'PENDING' | 'CHALLANS' | 'CERTIFICATES';
type PendingSubView = 'LIABILITIES' | 'SUMMARY';
type ChallanSubView = 'REGISTER' | 'PROOF';

export default function TreasuryPage() {
  const auth = useAuth();
  const { locale } = usePreferences();
  const activeCompany = auth.activeCompany;
  const companyId = activeCompany?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const root = '/app/banking/treasury';
  const tab: TabKey = pathname.endsWith('/certificates')
    ? 'CERTIFICATES'
    : pathname.includes('/challans') || pathname.endsWith('/proof')
      ? 'CHALLANS'
      : 'PENDING';
  const pendingView: PendingSubView = pathname.endsWith('/summary') ? 'SUMMARY' : 'LIABILITIES';
  const challanView: ChallanSubView = pathname.endsWith('/proof') ? 'PROOF' : 'REGISTER';
  const setTab = (view: TabKey) =>
    navigate(root + { PENDING: '/liabilities', CHALLANS: '/challans', CERTIFICATES: '/certificates' }[view]);
  const setPendingView = (view: PendingSubView) => navigate(root + (view === 'SUMMARY' ? '/summary' : '/liabilities'));
  const setChallanView = (view: ChallanSubView) => navigate(root + (view === 'PROOF' ? '/proof' : '/challans'));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canReverse = auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL');
  const canApprove = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');
  const canView = auth.hasCompanyPermission('VIEW_REPORTS');

  const references = useQuery({
    queryKey: ['treasury', companyId, 'references'],
    enabled: Boolean(companyId),
    queryFn: async () => {
      const [banks, profile] = await Promise.all([setupApi.bankAccounts(companyId), setupApi.profile(companyId)]);
      return { banks: banks.bankAccounts.filter((bank) => bank.status === 'ACTIVE'), profile: profile.company };
    },
  });
  const banks = references.data?.banks ?? [];
  const companyProfile = references.data?.profile ?? null;

  const tabs: Array<{ key: TabKey; step: number; en: string; bn: string; icon: typeof Landmark }> = [
    { key: 'PENDING', step: 1, en: 'Pending VDS/TDS', bn: 'অপেক্ষমাণ ভিডিএস/টিডিএস', icon: FileClock },
    { key: 'CHALLANS', step: 2, en: 'A-Challan', bn: 'এ-চালান', icon: Landmark },
    { key: 'CERTIFICATES', step: 3, en: 'Mushak 6.6', bn: 'মূসক ৬.৬', icon: FileCheck2 },
  ];

  if (!companyId) {
    return (
      <section className="ql-card rounded-ql-card mx-auto mt-6 max-w-3xl p-6">
        <h2 className="text-[22px] font-semibold text-ql-ink">
          {L('No company selected', 'কোনো কোম্পানি নির্বাচিত নেই')}
        </h2>
        <p className="mt-2 text-[14px] text-ql-ink-muted">
          {L(
            'Choose a company before working with treasury challans.',
            'ট্রেজারি চালানের কাজ করার আগে একটি কোম্পানি নির্বাচন করুন।',
          )}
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
              <CheckCircle2 size={13} aria-hidden="true" />{' '}
              {L('A-Challan Code 1/1141/0010/0311', 'এ-চালান কোড ১/১১৪১/০০১০/০৩১১')}
            </span>
          </>
        }
      />

      {references.isError ? (
        <ErrorBanner message={apiErrorMessage(references.error, locale)} onRetry={() => void references.refetch()} />
      ) : null}
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <nav className="ql-tab-bar" aria-label={L('Treasury pipeline', 'ট্রেজারি ধাপসমূহ')}>
        {tabs.map((entry, idx) => {
          const Icon = entry.icon;
          const active = tab === entry.key;
          return (
            <div key={entry.key} className="inline-flex items-center">
              {idx > 0 ? (
                <span aria-hidden="true" className="mx-1 text-xs font-semibold text-ql-ink-subtle">
                  →
                </span>
              ) : null}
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
                <span
                  className={`ql-num inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${active ? 'bg-ql-accent text-ql-accent-ink' : 'bg-ql-surface-muted text-ql-ink-muted'}`}
                >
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
          <div
            className="ql-seg flex-wrap"
            role="tablist"
            aria-label={L('Pending VDS/TDS views', 'অপেক্ষমাণ ভিডিএস/টিডিএস দৃশ্য')}
          >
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
