import { CircleAlert, CircleCheck, Info, ShieldAlert } from 'lucide-react';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { formatPoisha } from '../../core/money';
import type {
  ReportCheck,
  ReportException,
  ReportReviewStatus,
  ReportSection,
  ReportTemplate,
  StatementDrillDownTarget,
} from '../../reports/api';

type MoneyFn = (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;

export function reportReviewLabel(
  status: ReportReviewStatus | string | null | undefined,
  locale: 'en-BD' | 'bn-BD',
): string {
  if (status === 'PENDING_TAX_COUNSEL') {
    return localized(locale, 'Ready for Tax Review', 'কর পর্যালোচনার জন্য প্রস্তুত');
  }
  return humanizeEnumLabel(status, locale);
}

export function ReportAmount({ value, money, muted = false }: { value: string; money: MoneyFn; muted?: boolean }) {
  const poisha = BigInt(value);
  if (poisha === 0n) return <span className="ql-num text-ql-ink-subtle">—</span>;
  return <span className={`ql-num ${muted ? 'text-ql-ink-muted' : 'text-ql-ink'}`}>{money(poisha)}</span>;
}

export function TemplateBadge({ template, locale }: { template: ReportTemplate; locale: 'en-BD' | 'bn-BD' }) {
  const status = template.reviewStatus;
  const tone = status === 'APPROVED' ? 'ql-badge-success' : 'ql-badge-warn';
  const label =
    status === 'APPROVED'
      ? localized(locale, 'Template approved', 'টেমপ্লেট অনুমোদিত')
      : status === 'PENDING_TAX_COUNSEL'
        ? localized(locale, 'Ready for Tax Review', 'কর পর্যালোচনার জন্য প্রস্তুত')
        : reportReviewLabel(status, locale);
  return (
    <span className={`ql-badge ${tone}`} title={template.source}>
      <ShieldAlert size={12} /> {label} · v{template.version}
    </span>
  );
}

export function ReviewStatusBadge({ status, locale }: { status: ReportReviewStatus; locale: 'en-BD' | 'bn-BD' }) {
  if (status === 'APPROVED') {
    return <span className="ql-badge ql-badge-success">{localized(locale, 'Approved', 'অনুমোদিত')}</span>;
  }
  return <span className="ql-badge ql-badge-warn">{reportReviewLabel(status, locale)}</span>;
}

export function CheckList({
  checks,
  locale,
  money,
}: {
  checks: ReportCheck[];
  locale: 'en-BD' | 'bn-BD';
  money?: (amount: bigint) => string;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {checks.map((check) => {
        const tone = check.passed
          ? 'border-ql-success/35 bg-ql-success-soft'
          : check.blocksExport
            ? 'border-ql-danger/35 bg-ql-danger-soft'
            : 'border-ql-warning/35 bg-ql-warning-soft';
        const Icon = check.passed ? CircleCheck : check.blocksExport ? CircleAlert : Info;
        return (
          <div key={check.key} className={`rounded-xl border p-3 ${tone}`}>
            <p className="flex items-start gap-1.5 text-[12px] font-semibold text-ql-ink">
              <Icon
                size={13}
                className={
                  check.passed
                    ? 'mt-0.5 text-ql-success'
                    : check.blocksExport
                      ? 'mt-0.5 text-ql-danger'
                      : 'mt-0.5 text-ql-warning'
                }
                aria-hidden
              />
              <span>{localized(locale, check.labelEn, check.labelBn)}</span>
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-ql-ink-muted">
              {localized(locale, check.detailEn, check.detailBn)}
            </p>
            {check.differencePoisha !== null && check.differencePoisha !== '0' ? (
              <p className="ql-num mt-1 text-[12px] font-semibold text-ql-danger">
                {localized(locale, 'Difference', 'পার্থক্য')}:{' '}
                {money
                  ? money(BigInt(check.differencePoisha))
                  : formatPoisha(BigInt(check.differencePoisha), { locale })}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function ExceptionList({ exceptions, locale }: { exceptions: ReportException[]; locale: 'en-BD' | 'bn-BD' }) {
  if (exceptions.length === 0) {
    return (
      <div className="rounded-xl border border-ql-success/35 bg-ql-success-soft p-3 text-[12px] text-ql-ink">
        <p className="flex items-center gap-1.5 font-semibold">
          <CircleCheck size={13} className="text-ql-success" aria-hidden />{' '}
          {localized(locale, 'No exceptions recorded', 'কোনো ব্যতিক্রম নেই')}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {exceptions.map((entry) => (
        <div
          key={entry.code}
          className={`rounded-xl border p-3 ${entry.severity === 'BLOCKER' ? 'border-ql-danger/35 bg-ql-danger-soft' : entry.severity === 'WARNING' ? 'border-ql-warning/35 bg-ql-warning-soft' : 'border-ql-border bg-ql-surface-muted/40'}`}
        >
          <p className="flex items-start gap-1.5 text-[12px] font-semibold text-ql-ink">
            {entry.severity === 'BLOCKER' ? (
              <CircleAlert size={13} className="mt-0.5 text-ql-danger" aria-hidden />
            ) : (
              <Info size={13} className="mt-0.5 text-ql-warning" aria-hidden />
            )}
            <span>{humanizeEnumLabel(entry.code, locale)}</span>
          </p>
          <p className="mt-1 text-[12px] leading-relaxed text-ql-ink-muted">
            {localized(locale, entry.messageEn, entry.messageBn)}
          </p>
        </div>
      ))}
    </div>
  );
}

export function SectionTable({
  section,
  locale,
  money,
  comparativeLabel,
  currentLabel,
  onDrillAccount,
  onDrillDown,
}: {
  section: ReportSection;
  locale: 'en-BD' | 'bn-BD';
  money: MoneyFn;
  comparativeLabel: string;
  currentLabel: string;
  onDrillAccount?: (accountId: string) => void;
  onDrillDown?: (target: StatementDrillDownTarget) => void;
}) {
  return (
    <section className="ql-card overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ql-border bg-ql-surface-muted/65 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-ql-accent" aria-hidden="true" />
          <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-ql-ink">
            {localized(locale, section.titleEn, section.titleBn)}
          </h3>
        </div>
        <p className="ql-num text-[13px] font-semibold text-ql-ink">{money(BigInt(section.totalPoisha))}</p>
      </div>
      <div className="hidden overflow-x-auto md:block">
        <table className="ql-table w-full min-w-[560px] text-[12.5px]">
          <caption className="sr-only">{localized(locale, section.titleEn, section.titleBn)}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">
                {localized(locale, 'Account', 'হিসাব')}
              </th>
              <th scope="col" className="text-right">
                {currentLabel}
              </th>
              <th scope="col" className="text-right">
                {comparativeLabel}
              </th>
            </tr>
          </thead>
          <tbody>
            {section.lines.length === 0 ? (
              <tr>
                <td colSpan={3} className="text-center text-ql-ink-muted">
                  {localized(locale, 'No posted balance in this section.', 'এই অংশে কোনো পোস্টকৃত ব্যালেন্স নেই।')}
                </td>
              </tr>
            ) : (
              section.lines.map((line) => (
                <tr
                  key={`${section.key}:${line.accountId ?? line.accountNameEn}`}
                  className="transition-colors hover:bg-ql-brand-soft/25"
                >
                  <td>
                    <span className="ql-num text-[12px] text-ql-ink-muted">{line.accountCode ?? '—'}</span>{' '}
                    {onDrillDown ? (
                      <button
                        type="button"
                        onClick={() =>
                          onDrillDown({
                            noteRef: line.noteRef ?? undefined,
                            accountCode: line.kind === 'ACCOUNT' ? (line.accountCode ?? undefined) : undefined,
                            accountId: line.accountId ?? undefined,
                            accountScope: line.kind === 'DERIVED' && section.key === 'equity' ? 'profit' : undefined,
                            title: localized(locale, line.accountNameEn, line.accountNameBn ?? line.accountNameEn),
                            sourceLedger: line.kind === 'DERIVED',
                          })
                        }
                        className="cursor-pointer text-left font-medium text-ql-ink hover:text-ql-brand hover:underline"
                      >
                        {localized(locale, line.accountNameEn, line.accountNameBn ?? line.accountNameEn)}
                      </button>
                    ) : line.accountId && onDrillAccount ? (
                      <button
                        type="button"
                        onClick={() => onDrillAccount(line.accountId!)}
                        className="text-left font-medium text-ql-ink hover:text-ql-brand hover:underline"
                      >
                        {localized(locale, line.accountNameEn, line.accountNameBn ?? line.accountNameEn)}
                      </button>
                    ) : (
                      <span className="text-ql-ink">
                        {localized(locale, line.accountNameEn, line.accountNameBn ?? line.accountNameEn)}
                      </span>
                    )}
                    {line.note && line.noteRef && onDrillDown ? (
                      <button
                        type="button"
                        onClick={() =>
                          onDrillDown({
                            noteRef: line.noteRef!,
                            title: `${line.note} — ${localized(locale, 'Drill-down', 'বিস্তারিত')}`,
                          })
                        }
                        className="ml-2 cursor-pointer rounded-full border border-ql-border bg-ql-surface-muted px-2 py-0.5 text-[12px] font-semibold text-ql-brand hover:bg-ql-brand-soft"
                      >
                        {line.note}
                      </button>
                    ) : null}
                    {line.kind === 'DERIVED' ? (
                      <span className="ml-1.5 rounded-full bg-ql-brand-soft px-2 py-0.5 text-[12px] font-semibold text-ql-brand">
                        {localized(locale, 'Computed', 'গণনাকৃত')}
                      </span>
                    ) : null}
                  </td>
                  <td className="text-right">
                    <ReportAmount value={line.amountPoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={line.comparativePoisha} money={money} muted />
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-ql-border border-b-[3px] border-double bg-ql-surface-muted/45">
              <th
                scope="row"
                className={`text-right text-[12px] font-semibold text-ql-ink-muted ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.04em]'}`}
              >
                {localized(locale, 'Section total', 'অংশের মোট')}
              </th>
              <td className="text-right font-bold text-ql-ink">
                <ReportAmount value={section.totalPoisha} money={money} />
              </td>
              <td className="text-right">
                <ReportAmount value={section.comparativeTotalPoisha} money={money} muted />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="space-y-2 p-3 md:hidden">
        {section.lines.length === 0 ? (
          <p className="py-2 text-center text-[12px] text-ql-ink-muted">
            {localized(locale, 'No posted balance in this section.', 'এই অংশে কোনো পোস্টকৃত ব্যালেন্স নেই।')}
          </p>
        ) : (
          section.lines.map((line) => (
            <div
              key={`${section.key}:${line.accountId ?? line.accountNameEn}`}
              className="ql-card space-y-1 p-2.5 text-[12px]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <span className="ql-num text-[12px] text-ql-ink-muted">{line.accountCode ?? '—'}</span>{' '}
                  {onDrillDown ? (
                    <button
                      type="button"
                      onClick={() =>
                        onDrillDown({
                          noteRef: line.noteRef ?? undefined,
                          accountCode: line.kind === 'ACCOUNT' ? (line.accountCode ?? undefined) : undefined,
                          accountId: line.accountId ?? undefined,
                          accountScope: line.kind === 'DERIVED' && section.key === 'equity' ? 'profit' : undefined,
                          title: localized(locale, line.accountNameEn, line.accountNameBn ?? line.accountNameEn),
                          sourceLedger: line.kind === 'DERIVED',
                        })
                      }
                      className="cursor-pointer text-left font-medium text-ql-ink hover:text-ql-brand hover:underline"
                    >
                      {localized(locale, line.accountNameEn, line.accountNameBn ?? line.accountNameEn)}
                    </button>
                  ) : line.accountId && onDrillAccount ? (
                    <button
                      type="button"
                      onClick={() => onDrillAccount(line.accountId!)}
                      className="text-left font-medium text-ql-ink hover:text-ql-brand hover:underline"
                    >
                      {localized(locale, line.accountNameEn, line.accountNameBn ?? line.accountNameEn)}
                    </button>
                  ) : (
                    <span className="text-ql-ink">
                      {localized(locale, line.accountNameEn, line.accountNameBn ?? line.accountNameEn)}
                    </span>
                  )}
                  {line.note && line.noteRef && onDrillDown ? (
                    <button
                      type="button"
                      onClick={() =>
                        onDrillDown({
                          noteRef: line.noteRef!,
                          title: `${line.note} — ${localized(locale, 'Drill-down', 'বিস্তারিত')}`,
                        })
                      }
                      className="ml-2 cursor-pointer rounded-full border border-ql-border bg-ql-surface-muted px-2 py-0.5 text-[12px] font-semibold text-ql-brand hover:bg-ql-brand-soft"
                    >
                      {line.note}
                    </button>
                  ) : null}
                  {line.kind === 'DERIVED' ? (
                    <span className="ml-1.5 rounded-full bg-ql-brand-soft px-1.5 py-0.5 text-[12px] font-semibold text-ql-brand">
                      {localized(locale, 'Computed', 'গণনাকৃত')}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-ql-border/60 pt-1">
                <span className="text-[12px] text-ql-ink-muted">{currentLabel}:</span>
                <span className="ql-num font-semibold text-ql-ink">
                  <ReportAmount value={line.amountPoisha} money={money} />
                </span>
              </div>
              {line.comparativePoisha ? (
                <div className="flex items-center justify-between text-[12px] text-ql-ink-muted">
                  <span>{comparativeLabel}:</span>
                  <span className="ql-num">
                    <ReportAmount value={line.comparativePoisha} money={money} muted />
                  </span>
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    </section>
  );
}

export function ReportEmpty({
  messageEn,
  messageBn,
  locale,
}: {
  messageEn: string;
  messageBn: string;
  locale: 'en-BD' | 'bn-BD';
}) {
  return (
    <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-6 text-center text-[13px] text-ql-ink-muted">
      {localized(locale, messageEn, messageBn)}
    </div>
  );
}
