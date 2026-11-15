import { useCallback, useState } from 'react';
import { ShieldCheck, TriangleAlert } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { salesApi, type SalesTaxPolicy } from '../../sales/api';
import type { SetupAccount } from '../../setup/api';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { DataTableContainer } from '../../components/ui/DataTable';
import { SALES_INPUT, SALES_SELECT, todayIso } from './salesUi';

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
      <section className="ql-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[22px] font-semibold tracking-[-0.03em] text-ql-ink">{L('Sales tax policy approval', 'বিক্রয় কর নীতি অনুমোদন')}</h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'Confirm who verified this VAT rule-pack version, their qualification, reference document, and Output VAT liability account so invoices can be posted cleanly.',
                'এই ভ্যাট রুল-প্যাক সংস্করণটি কে যাচাই করেছেন, তাঁর যোগ্যতা, উৎস নথি ও আউটপুট ভ্যাট হিসাব এখানে সংরক্ষণ করুন যাতে চালান নির্বিঘ্নে পোস্ট করা যায়।',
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
        <dl className="mt-4 grid gap-3 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-ql-ink-muted">{L('Rule pack version', 'রুল প্যাক সংস্করণ')}</dt><dd className="mt-1 font-mono font-semibold text-ql-ink">{policy.pack.version}</dd></div>
          <div><dt className="text-ql-ink-muted">{L('Pack status', 'প্যাক স্ট্যাটাস')}</dt><dd className="mt-1 font-semibold text-ql-ink">{humanizeEnumLabel(policy.pack.reviewerStatus, locale)}</dd></div>
          <div><dt className="text-ql-ink-muted">{L('Effective from', 'কার্যকর থেকে')}</dt><dd className="mt-1 font-semibold text-ql-ink">{policy.pack.effectiveFrom}</dd></div>
          <div><dt className="text-ql-ink-muted">{L('Pack owner', 'প্যাক মালিক')}</dt><dd className="mt-1 text-ql-ink-soft">{policy.pack.reviewer}</dd></div>
          {policy.approval ? (
            <>
              <div><dt className="text-ql-ink-muted">{L('Reviewer', 'পর্যালোচক')}</dt><dd className="mt-1 font-semibold text-ql-ink">{policy.approval.reviewerName}</dd></div>
              <div><dt className="text-ql-ink-muted">{L('Qualification', 'যোগ্যতা')}</dt><dd className="mt-1 text-ql-ink-soft">{policy.approval.reviewerQualification}</dd></div>
              <div><dt className="text-ql-ink-muted">{L('Reviewed on', 'পর্যালোচনার তারিখ')}</dt><dd className="mt-1 text-ql-ink-soft">{policy.approval.reviewedAt}</dd></div>
              <div><dt className="text-ql-ink-muted">{L('Output VAT account', 'আউটপুট ভ্যাট হিসাব')}</dt><dd className="mt-1 text-ql-ink-soft">{policy.approval.outputVatAccountCode} · {policy.approval.outputVatAccountName}</dd></div>
              <div className="sm:col-span-2 lg:col-span-4"><dt className="text-ql-ink-muted">{L('Source reference', 'উৎস রেফারেন্স')}</dt><dd className="mt-1 text-ql-ink-soft">{policy.approval.sourceReference}</dd></div>
            </>
          ) : null}
        </dl>
        <DataTableContainer className="mt-4">
          <table className="ql-table w-full min-w-[800px] text-[13px]">
            <caption className="sr-only">{L('Sales VAT categories in the rule pack', 'রুল প্যাকে বিক্রয় ভ্যাট শ্রেণি')}</caption>
            <thead><tr><th scope="col" className="text-left">{L('Category', 'শ্রেণি')}</th><th scope="col" className="text-right">{L('Rate', 'হার')}</th><th scope="col" className="text-left">{L('Rule', 'রুল')}</th><th scope="col" className="text-left">{L('Citation', 'উদ্ধৃতি')}</th><th scope="col" className="text-left">{L('Verification', 'যাচাই')}</th></tr></thead>
            <tbody>
              {Object.values(policy.pack.categories).map((category) => (
                <tr key={category.category}>
                  <td className="font-semibold text-ql-ink">{humanizeEnumLabel(category.category, locale)}</td>
                  <td className="ql-num text-right">{(category.rateBps / 100).toFixed(2)}%</td>
                  <td className="font-mono text-[12px]">{category.ruleId ?? '—'}</td>
                  <td className="max-w-[420px] text-[12px] text-ql-ink-soft">{category.citation ?? '—'}</td>
                  <td>{category.verifyFlag === true ? <span className="ql-badge ql-badge-warn">{L('Requires verification', 'যাচাই প্রয়োজন')}</span> : category.verifyFlag === false ? <span className="ql-badge ql-badge-success">{L('Reviewed', 'পর্যালোচিত')}</span> : <span className="ql-badge ql-badge-neutral">{L('Not configured', 'কনফিগার করা হয়নি')}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTableContainer>
      </section>

      <section className="ql-card p-4 sm:p-6">
        <h3 className="text-[18px] font-semibold text-ql-ink">{L('Record reviewer approval', 'পর্যালোচকের অনুমোদন সংরক্ষণ')}</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
          {L(
            'Only record approval after an external qualified reviewer has checked the pack against the official sources. This is a configuration record, not a substitute for professional advice.',
            'শুধুমাত্র বাহ্যিক যোগ্য পর্যালোচক সরকারি উৎসের সাথে প্যাক যাচাই করার পর অনুমোদন সংরক্ষণ করুন। এটি একটি কনফিগারেশন রেকর্ড, পেশাদার পরামর্শের বিকল্প নয়।',
          )}
        </p>
        {!canManage ? (
          <div className="mt-3"><Notice message={L('Company settings permission is required to record this approval.', 'এই অনুমোদন সংরক্ষণ করতে কোম্পানি সেটিংস অনুমোদন প্রয়োজন।')} tone="warning" /></div>
        ) : (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block text-[12px] font-semibold text-ql-ink-soft">{L('Reviewer name', 'পর্যালোচকের নাম')}<input value={reviewerName} onChange={(event) => setReviewerName(event.target.value)} maxLength={200} className={`${SALES_INPUT} mt-1`} /></label>
              <label className="block text-[12px] font-semibold text-ql-ink-soft">{L('Qualification', 'যোগ্যতা')}<input value={reviewerQualification} onChange={(event) => setReviewerQualification(event.target.value)} maxLength={200} className={`${SALES_INPUT} mt-1`} placeholder={L('FCA, tax counsel, etc.', 'এফসিএ, ট্যাক্স কাউন্সেল ইত্যাদি')} /></label>
              <label className="block text-[12px] font-semibold text-ql-ink-soft sm:col-span-2">{L('Source / engagement reference', 'উৎস / এনগেজমেন্ট রেফারেন্স')}<input value={sourceReference} onChange={(event) => setSourceReference(event.target.value)} maxLength={500} className={`${SALES_INPUT} mt-1`} /></label>
              <label className="block text-[12px] font-semibold text-ql-ink-soft">{L('Reviewed on', 'পর্যালোচনার তারিখ')}<input type="date" value={reviewedAt} onChange={(event) => setReviewedAt(event.target.value)} className={`${SALES_INPUT} mt-1`} /></label>
              <label className="block text-[12px] font-semibold text-ql-ink-soft">{L('Output VAT account', 'আউটপুট ভ্যাট হিসাব')}<select value={outputVatAccountId} onChange={(event) => setOutputVatAccountId(event.target.value)} className={`${SALES_SELECT} mt-1`}><option value="">{L('Choose a liability account', 'দায় হিসাব নির্বাচন করুন')}</option>{liabilityAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.nameEn}</option>)}</select></label>
            </div>
            <button type="button" onClick={() => void submit()} disabled={busy || !canSubmit} className="ql-btn ql-btn-primary mt-4 min-h-11 text-[13px]">
              <ShieldCheck size={15} /> {busy ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Record approval', 'অনুমোদন সংরক্ষণ')}
            </button>
          </>
        )}
      </section>
    </div>
  );
}
