import { Sparkles, CheckCircle2, ArrowRight } from 'lucide-react';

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
    <div className="guided-only ql-card border border-line bg-surface-2/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="ql-kicker flex items-center gap-1.5">
            <Sparkles size={13} /> {kicker}
          </p>
          <h3 className="text-[15px] font-semibold tracking-[-0.02em] text-ink-900">
            {title}
          </h3>
          <p className="max-w-3xl text-[13px] leading-relaxed text-ink-500">
            {description}
          </p>
        </div>
        {actionLabel && onAction ? (
          <button
            type="button"
            onClick={onAction}
            className="ql-btn ql-btn-secondary min-h-9 text-[12px]"
          >
            {actionLabel} <ArrowRight size={13} />
          </button>
        ) : null}
      </div>
      {steps.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 pt-2 border-t border-line/60">
          {steps.map((step, index) => (
            <span
              key={step.label}
              className={`ql-badge text-[11px] ${
                step.done ? 'ql-badge-success' : 'ql-badge-neutral'
              }`}
            >
              {step.done ? <CheckCircle2 size={11} /> : <span>{index + 1}.</span>}{' '}
              {step.label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default GuidedBannerCard;
