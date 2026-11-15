import { ArrowRight, CheckCircle2, Circle } from 'lucide-react';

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
    <section className="guided-only rounded-ql-card border border-ql-border bg-ql-surface p-5 shadow-ql-card">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[16px] font-bold tracking-[-0.02em] text-ql-ink">{title}</h3>
            {kicker ? <span className="ql-badge ql-badge-neutral text-[12px]">{kicker}</span> : null}
          </div>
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
          {steps.map((step) => (
            <li
              key={step.label}
              className={`flex items-center gap-2.5 rounded-ql-control border px-3 py-2.5 text-[12.5px] font-semibold transition-colors ${
                step.done
                  ? 'border-ql-accent/40 bg-ql-accent-soft/50 text-ql-ink'
                  : 'border-ql-border bg-ql-surface-muted/60 text-ql-ink-muted'
              }`}
            >
              <span
                aria-hidden="true"
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${
                  step.done
                    ? 'bg-ql-brand text-ql-brand-ink'
                    : 'border border-ql-border bg-ql-surface text-ql-ink-subtle'
                }`}
              >
                {step.done ? <CheckCircle2 size={14} /> : <Circle size={12} />}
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
