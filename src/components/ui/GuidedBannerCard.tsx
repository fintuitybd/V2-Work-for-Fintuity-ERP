import { ArrowRight, CheckCircle2 } from 'lucide-react';

export interface GuidedStep {
  label: string;
  done?: boolean;
}

export interface GuidedBannerCardProps {
  kicker: string;
  title: string;
  description: string;
  steps?: GuidedStep[];
  actionLabel?: string;
  onAction?: () => void;
}

export function GuidedBannerCard({
  kicker,
  title,
  description,
  steps = [],
  actionLabel,
  onAction,
}: GuidedBannerCardProps) {
  return (
    <section
      aria-label={title}
      className="ql-apple-card guided-only p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <p className="inline-flex items-center gap-2 text-[12px] font-semibold tracking-tight text-ql-accent">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-ql-accent" aria-hidden="true" />
            <span>{kicker}</span>
          </p>
          <h3 className="text-[16px] font-bold tracking-[-0.025em] text-ql-ink">{title}</h3>
          <p className="max-w-3xl text-[13.5px] leading-relaxed text-ql-ink-muted">{description}</p>
        </div>
        {actionLabel && onAction ? (
          <button
            type="button"
            onClick={onAction}
            className="ql-btn ql-btn-primary min-h-10 text-[13px]"
          >
            <span>{actionLabel}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {steps.length > 0 ? (
        <ul className="mt-4 grid gap-2.5 border-t border-ql-border pt-4 sm:grid-cols-3">
          {steps.map((step, index) => (
            <li
              key={step.label}
              className={`flex items-center gap-2.5 rounded-[11px] border px-3 py-2.5 text-[12.5px] font-semibold transition-colors ${
                step.done
                  ? 'border-ql-accent/40 bg-ql-accent-soft/45 text-ql-ink'
                  : 'border-ql-border bg-ql-surface-muted/50 text-ql-ink-muted'
              }`}
            >
              <span
                aria-hidden="true"
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full font-sans text-[12px] font-bold tabular-nums ${
                  step.done
                    ? 'bg-ql-brand text-ql-brand-ink'
                    : 'bg-ql-surface text-ql-accent ring-1 ring-ql-border'
                }`}
              >
                {step.done ? <CheckCircle2 size={13} /> : `0${index + 1}`}
              </span>
              <span className="truncate">{step.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export default GuidedBannerCard;
