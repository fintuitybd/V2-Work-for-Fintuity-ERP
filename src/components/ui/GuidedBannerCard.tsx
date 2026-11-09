import { CheckCircle2, ArrowRight } from 'lucide-react';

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
    <div className="guided-only relative overflow-hidden rounded-[16px] border border-ql-border bg-ql-surface p-5 shadow-[0_10px_28px_-18px_rgba(8,45,88,0.1)]">
      <div
        className="absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r from-[#082d58] via-[#0b416d] to-[#00b9a8]"
        aria-hidden="true"
      />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <p className="inline-flex items-center gap-2 text-[10.5px] font-extrabold uppercase tracking-[0.16em] text-[#128c84] dark:text-ql-accent">
            <span className="inline-block h-[1.5px] w-5 bg-ql-accent" aria-hidden="true" />
            <span>{kicker}</span>
          </p>
          <h3 className="text-[16px] font-extrabold tracking-[-0.025em] text-ql-ink">{title}</h3>
          <p className="max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">{description}</p>
        </div>
        {actionLabel && onAction ? (
          <button
            type="button"
            onClick={onAction}
            className="ql-btn ql-btn-primary min-h-9 text-[12.5px]"
          >
            {actionLabel} <ArrowRight size={13} />
          </button>
        ) : null}
      </div>
      {steps.length > 0 ? (
        <div className="mt-4 grid gap-2.5 border-t border-ql-border pt-4 sm:grid-cols-3">
          {steps.map((step, index) => (
            <div
              key={step.label}
              className={`flex items-center gap-2.5 rounded-[11px] border px-3 py-2.5 text-[12px] font-bold transition-colors ${
                step.done
                  ? 'border-ql-accent/35 bg-ql-accent-soft/45 text-ql-ink'
                  : 'border-ql-border bg-ql-surface-muted/50 text-ql-ink-muted'
              }`}
            >
              <span
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full font-mono text-[10.5px] font-extrabold ${
                  step.done
                    ? 'bg-[#082d58] text-[#17d3c0] ring-4 ring-[#00b9a8]/15'
                    : 'bg-ql-surface text-ql-ink-muted ring-1 ring-ql-border'
                }`}
              >
                {step.done ? <CheckCircle2 size={13} /> : `0${index + 1}`}
              </span>
              <span className="truncate">{step.label}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default GuidedBannerCard;
