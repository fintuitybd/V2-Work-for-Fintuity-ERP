import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { Notice } from '../setup/setupUi';
import { REPORT_SUITES, TABS } from './reportOptions';

export function DemoReportPreview() {
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => localized(locale, en, bn);

  return (
    <div className="space-y-5">
      <header className="ql-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="ql-terra-diamond" aria-hidden="true" />
          <span className="ql-terra-eyebrow">
            {L('Financial & Statutory Reporting', 'আর্থিক ও সংবিধিবদ্ধ প্রতিবেদন')}
          </span>
        </div>
        <h1 className="mt-1.5 text-[27px] font-semibold leading-tight tracking-[-0.03em] text-ql-ink">
          {L('Reports, VAT registers and financial statements', 'রিপোর্ট, ভ্যাট রেজিস্টার ও আর্থিক বিবরণী')}
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="ql-badge ql-badge-warn inline-flex">
            {L('Management accounts — unaudited', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়')}
          </span>
          <span className="ql-badge ql-badge-neutral inline-flex">{L('Preview Workspace', 'নমুনা কর্মক্ষেত্র')}</span>
        </div>
      </header>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {REPORT_SUITES.map((suite) => {
          const Icon = suite.icon;
          return (
            <div key={suite.key} className="ql-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand">
                  <Icon size={15} />
                </span>
                <span className="rounded-full bg-ql-surface-muted px-2.5 py-0.5 text-[12px] font-medium text-ql-ink-muted">
                  {TABS.filter((entry) => entry.suite === suite.key).length} {L('views', 'টি ভিউ')}
                </span>
              </div>
              <p className="mt-3 text-[14px] font-semibold tracking-[-0.02em] text-ql-ink">{L(suite.en, suite.bn)}</p>
            </div>
          );
        })}
      </div>
      <Notice
        message={L(
          'Sample preview mode is active. Sign in to your company workspace to generate live financial statements, Mushak 9.1 VAT returns, Section 177 withholding schedules, Quarterly AIT summaries, and CFO ratio analytics.',
          'নমুনা প্রিভিউ মোড চালু রয়েছে। সরাসরি আর্থিক বিবরণী, মূসক ৯.১ ভ্যাট রিটার্ন, ধারা ১৭৭ উৎসে কর তালিকা, ত্রৈমাসিক এআইটি সারসংক্ষেপ এবং সিএফও অনুপাত বিশ্লেষণ দেখতে আপনার কোম্পানি ওয়ার্কস্পেসে সাইন ইন করুন।',
        )}
        tone="info"
      />
    </div>
  );
}
