import { useCallback, useState } from 'react';
import { ShieldCheck, TriangleAlert } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { salesApi, type SalesTaxPolicy } from '../../sales/api';
import type { SetupAccount } from '../../setup/api';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { NbrTaxScheduleSection } from '../../components/tax/NbrTaxScheduleSection';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { DataTableContainer } from '../../components/ui/DataTable';
import { SALES_INPUT, SALES_SELECT, TERRA_THEAD_ROW_CLASS, thLabelClass, todayIso } from './salesUi';

export function TaxPolicyPanel({
  companyId,
  policy,
  accounts,
  canManage,
  onApproved,
}: {
  companyId: string;
  policy: SalesTaxPolicy;
  accounts: SetupAccount[];
  canManage: boolean;
  onApproved: (policy: SalesTaxPolicy) => void;
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const liabilityAccounts = accounts.filter((account) => account.isActive && account.accountType === 'LIABILITY');
  const [reviewerName, setReviewerName] = useState(policy.approval?.reviewerName ?? '');
  const [reviewerQualification, setReviewerQualification] = useState(policy.approval?.reviewerQualification ?? '');
  const [sourceReference, setSourceReference] = useState(policy.approval?.sourceReference ?? '');
  const [reviewedAt, setReviewedAt] = useState(policy.approval?.reviewedAt ?? todayIso());
  const [outputVatAccountId, setOutputVatAccountId] = useState(policy.approval?.outputVatAccountId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await salesApi.approveTaxPolicy(companyId, {
        reviewerName,
        reviewerQualification,
        sourceReference,
        reviewedAt,
        outputVatAccountId,
        rulePackVersion: policy.pack.version,
      });
      onApproved(response.policy);
      setNotice(L('Reviewer approval recorded for the exact rule-pack version.', 'সঠিক রুল-প্যাক সংস্করণের জন্য পর্যালোচকের অনুমোদন সংরক্ষিত হয়েছে।'));
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const canSubmit =
    canManage &&
    reviewerName.trim().length >= 3 &&
    reviewerQualification.trim().length >= 3 &&
    sourceReference.trim().length >= 3 &&
    outputVatAccountId &&
    reviewedAt;

  return (
    <div className="space-y-4">
      <NbrTaxScheduleSection
        companyId={companyId}
        canManage={canManage}
        onSynced={async () => {
          const fresh = await salesApi.taxPolicy(companyId);
          onApproved(fresh.policy);
        }}
      />

      <section className="ql-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.03em] text-ql-ink">{L('Sales tax policy status', 'বিক্রয় কর নীতির অবস্থা')}</h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'Active VAT category schedule and linked Output VAT liability account for posting sales invoices and Mushak 6.3 challans.',
                'বিক্রয় চালান ও মূসক ৬.৩ চালান পোস্ট করার জন্য সক্রিয় ভ্যাট শ্রেণি তফসিল এবং আউটপুট ভ্যাট দায় হিসাব।',
              )}
            </p>
          </div>
          <span className={`ql-badge ${policy.canPost ? 'ql-badge-success' : 'ql-badge-danger'}`}>
            {policy.canPost ? <ShieldCheck size={13} /> : <TriangleAlert size={13} />}
            {policy.canPost ? L('Posting enabled', 'পোস্টিং সক্রিয়') : L('Posting blocked', 'পোস্টিং বন্ধ')}
          </span>
        </div>
        {error ? <div className="mt-4"><ErrorBanner message={error} /></div> : null}
        {notice ? <div className="mt-4"><Notice message={notice} tone="success" /></div> : null}
        {!policy.canPost && policy.blockingReason ? (
          <div className="mt-4"><Notice message={policy.blockingReason} tone="warning" /></div>
        ) : null}
        <dl className="mt-4 grid gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border text-[13px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="bg-ql-surface px-4 py-3"><dt className="text-[12px] font-medium text-ql-ink-muted">{L('Rule pack version', 'রুল প্যাক সংস্করণ')}</dt><dd className="ql-num mt-1 font-semibold text-ql-ink">{policy.pack.version}</dd></div>
          <div className="bg-ql-surface px-4 py-3"><dt className="text-[12px] font-medium text-ql-ink-muted">{L('Pack status', 'প্যাক স্ট্যাটাস')}</dt><dd className="mt-1 font-semibold text-ql-ink">{humanizeEnumLabel(policy.pack.reviewerStatus, locale)}</dd></div>
          <div className="bg-ql-surface px-4 py-3"><dt className="text-[12px] font-medium text-ql-ink-muted">{L('Effective from', 'কার্যকর থেকে')}</dt><dd className="ql-num mt-1 font-semibold text-ql-ink">{policy.pack.effectiveFrom}</dd></div>
          <div className="bg-ql-surface px-4 py-3"><dt className="text-[12px] font-medium text-ql-ink-muted">{L('Pack owner', 'প্যাক মালিক')}</dt><dd className="mt-1 text-ql-ink-muted">{policy.pack.reviewer}</dd></div>
          {policy.approval ? (
            <>
              <div className="bg-ql-surface px-4 py-3"><dt className="text-[12px] font-medium text-ql-ink-muted">{L('Activated by / Reviewer', 'সক্রিয়কারী / পর্যালোচক')}</dt><dd className="mt-1 font-semibold text-ql-ink">{policy.approval.reviewerName}</dd></div>
              <div className="bg-ql-surface px-4 py-3"><dt className="text-[12px] font-medium text-ql-ink-muted">{L('Basis', 'ভিত্তি')}</dt><dd className="mt-1 text-ql-ink-muted">{policy.approval.reviewerQualification}</dd></div>
              <div className="bg-ql-surface px-4 py-3"><dt className="text-[12px] font-medium text-ql-ink-muted">{L('Reviewed on', 'তারিখ')}</dt><dd className="ql-num mt-1 text-ql-ink-muted">{policy.approval.reviewedAt}</dd></div>
              <div className="bg-ql-surface px-4 py-3"><dt className="text-[12px] font-medium text-ql-ink-muted">{L('Output VAT account', 'আউটপুট ভ্যাট হিসাব')}</dt><dd className="ql-num mt-1 text-ql-ink-muted">{policy.approval.outputVatAccountCode} · {policy.approval.outputVatAccountName}</dd></div>
              <div className="bg-ql-surface-muted/60 px-4 py-3 sm:col-span-2 lg:col-span-4"><dt className="text-[12px] font-medium text-ql-ink-muted">{L('Source reference', 'উৎস রেফারেন্স')}</dt><dd className="mt-1 text-ql-ink-muted">{policy.approval.sourceReference}</dd></div>
            </>
          ) : null}
        </dl>
        <DataTableContainer className="mt-4">
          <table className="ql-table w-full min-w-[800px] text-[13px]">
            <caption className="sr-only">{L('Sales VAT categories in the rule pack', 'রুল প্যাকে বিক্রয় ভ্যাট শ্রেণি')}</caption>
            <thead>
              <tr className={TERRA_THEAD_ROW_CLASS}>
                <th scope="col" className={thLabelClass(locale)}>{L('Category', 'শ্রেণি')}</th>
                <th scope="col" className={thLabelClass(locale, 'right')}>{L('Rate', 'হার')}</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Rule', 'রুল')}</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Citation', 'উদ্ধৃতি')}</th>
                <th scope="col" className={thLabelClass(locale)}>{L('Verification', 'যাচাই')}</th>
              </tr>
            </thead>
            <tbody>
              {Object.values(policy.pack.categories).map((category) => (
                <tr key={category.category} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                  <td className="font-semibold text-ql-ink">{humanizeEnumLabel(category.category, locale)}</td>
                  <td className="ql-num text-right">{(category.rateBps / 100).toFixed(2)}%</td>
                  <td className="ql-num text-[12px]">{category.ruleId ?? '—'}</td>
                  <td className="max-w-[420px] text-[12px] text-ql-ink-muted">{category.citation ?? '—'}</td>
                  <td>{policy.canPost ? <span className="ql-badge ql-badge-success">{L('Active', 'সক্রিয়')}</span> : category.verifyFlag === true ? <span className="ql-badge ql-badge-warn">{L('Sync NBR above', 'উপরে সিঙ্ক করুন')}</span> : <span className="ql-badge ql-badge-neutral">{L('Configured', 'কনফিগারড')}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTableContainer>
      </section>

      <details className="ql-card p-4 sm:p-5">
        <summary className="cursor-pointer select-none text-[15px] font-semibold text-ql-ink">
          {L('Advanced: Custom Output VAT GL override & named tax counsel sign-off', 'উন্নত: কাস্টম আউটপুট ভ্যাট জিএল ও কর পরামর্শকের স্বাক্ষর')}
        </summary>
        <p className="mt-2 text-[13px] leading-relaxed text-ql-ink-muted">
          {L(
            'Use this section only if you want to assign a custom liability GL account or record an external Chartered Accountant review reference manually.',
            'কেবলমাত্র ভিন্ন আউটপুট ভ্যাট দায় হিসাব নির্ধারণ বা বাহ্যিক চার্টার্ড অ্যাকাউন্ট্যান্টের রেফারেন্স সংরক্ষণের জন্য ব্যবহার করুন।',
          )}
        </p>
        {!canManage ? (
          <div className="mt-3"><Notice message={L('Company settings permission is required to record this approval.', 'এই অনুমোদন সংরক্ষণ করতে কোম্পানি সেটিংস অনুমোদন প্রয়োজন।')} tone="warning" /></div>
        ) : (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block text-[12px] font-semibold text-ql-ink-muted">{L('Reviewer name', 'পর্যালোচকের নাম')}<input value={reviewerName} onChange={(event) => setReviewerName(event.target.value)} maxLength={200} className={`${SALES_INPUT} mt-1`} /></label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">{L('Qualification', 'যোগ্যতা')}<input value={reviewerQualification} onChange={(event) => setReviewerQualification(event.target.value)} maxLength={200} className={`${SALES_INPUT} mt-1`} placeholder={L('FCA, tax counsel, etc.', 'এফসিএ, ট্যাক্স কাউন্সেল ইত্যাদি')} /></label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted sm:col-span-2">{L('Source / engagement reference', 'উৎস / এনগেজমেন্ট রেফারেন্স')}<input value={sourceReference} onChange={(event) => setSourceReference(event.target.value)} maxLength={500} className={`${SALES_INPUT} mt-1`} /></label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">{L('Reviewed on', 'পর্যালোচনার তারিখ')}<input type="date" value={reviewedAt} onChange={(event) => setReviewedAt(event.target.value)} className={`${SALES_INPUT} mt-1`} /></label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">{L('Output VAT account', 'আউটপুট ভ্যাট হিসাব')}<select value={outputVatAccountId} onChange={(event) => setOutputVatAccountId(event.target.value)} className={`${SALES_SELECT} mt-1`}><option value="">{L('Choose a liability account', 'দায় হিসাব নির্বাচন করুন')}</option>{liabilityAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.nameEn}</option>)}</select></label>
            </div>
            <button type="button" onClick={() => void submit()} disabled={busy || !canSubmit} className="ql-btn ql-btn-secondary mt-4 min-h-10 text-[13px]">
              <ShieldCheck size={15} /> {busy ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save manual override', 'ম্যানুয়াল অনুমোদন সংরক্ষণ')}
            </button>
          </>
        )}
      </details>
    </div>
  );
}
