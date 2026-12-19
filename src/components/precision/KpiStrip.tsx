import { AlertTriangle, RotateCw } from 'lucide-react';

export type KpiMetricStatus = 'ok' | 'loading' | 'error' | 'inaccessible' | 'not_applicable';
export type KpiMetricTone = 'default' | 'success' | 'warning' | 'danger';

export interface KpiMetricItem {
  id: string;
  label: string;
  value: string | null;
  sublabel?: string;
  status: KpiMetricStatus;
  errorMessage?: string;
  onRetry?: () => void;
  retryLabel?: string;
  href?: string;
  tone?: KpiMetricTone;
}

export interface KpiStripProps {
  items: readonly KpiMetricItem[];
  ariaLabel?: string;
  className?: string;
}

const VALUE_TONE_CLASSES: Record<KpiMetricTone, string> = {
  default: 'text-ql-ink',
  success: 'text-[rgb(var(--ql-success-ink))]',
  warning: 'text-ql-warning',
  danger: 'text-[rgb(var(--ql-danger-ink))]',
};

function resolveKpiGridColsClass(count: number): string {
  if (count <= 1) return 'grid-cols-1';
  if (count === 2) return 'grid-cols-1 sm:grid-cols-2';
  if (count === 3) return 'grid-cols-1 sm:grid-cols-3';
  return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';
}

function resolveKpiCellBorderClass(index: number, count: number): string {
  if (count <= 1) return '';
  const mobileBottom = index < count - 1 ? 'border-b' : 'border-b-0';

  if (count === 2) {
    const smEnd = index === 0 ? 'sm:border-e' : 'sm:border-e-0';
    return `border-ql-border ${mobileBottom} sm:border-b-0 ${smEnd}`;
  }

  if (count === 3) {
    const smEnd = index < 2 ? 'sm:border-e' : 'sm:border-e-0';
    return `border-ql-border ${mobileBottom} sm:border-b-0 ${smEnd}`;
  }

  const smRows = Math.ceil(count / 2);
  const smBottom = Math.floor(index / 2) < smRows - 1 ? 'sm:border-b' : 'sm:border-b-0';
  const smEnd = index % 2 === 0 ? 'sm:border-e' : 'sm:border-e-0';
  const lgRows = Math.ceil(count / 4);
  const lgBottom = Math.floor(index / 4) < lgRows - 1 ? 'lg:border-b' : 'lg:border-b-0';
  const lgEnd = index % 4 !== 3 ? 'lg:border-e' : 'lg:border-e-0';
  return `border-ql-border ${mobileBottom} ${smBottom} ${smEnd} ${lgBottom} ${lgEnd}`;
}

/**
 * Flat hairline N-metric KPI strip with strict Zero Silent Zeroes discipline.
 * Renders layout-matched skeletons while loading and explicit role="alert" errors when degraded.
 */
export function KpiStrip({ items, ariaLabel = 'Key metrics', className = '' }: KpiStripProps) {
  const gridColsClass = resolveKpiGridColsClass(items.length);

  return (
    <section
      aria-label={ariaLabel}
      className={`grid ${gridColsClass} overflow-hidden rounded-ql-card border border-ql-border bg-ql-surface [.hc_&]:border-2 [.hc_&]:border-ql-border-strong ${className}`.trim()}
    >
      {items.map((item, index) => {
        const isDegradedError = item.status === 'error' || (item.status === 'ok' && item.value === null);
        const cellBorderClass = resolveKpiCellBorderClass(index, items.length);

        if (item.status === 'loading') {
          return (
            <div
              key={item.id}
              aria-busy="true"
              className={`flex min-w-0 flex-col justify-between gap-2 bg-ql-surface py-3.5 ps-4 pe-4 ${cellBorderClass}`.trim()}
            >
              <span className="sr-only">{item.label}</span>
              <div className="ql-skeleton h-4 w-24" aria-hidden="true" />
              <div className="ql-skeleton h-7 w-32" aria-hidden="true" />
              <div className="ql-skeleton h-3 w-20" aria-hidden="true" />
            </div>
          );
        }

        if (isDegradedError) {
          const errorMsg = item.errorMessage ?? 'Failed to load';
          return (
            <div
              key={item.id}
              className={`flex min-w-0 flex-col justify-between gap-1.5 bg-ql-surface py-3.5 ps-4 pe-4 ${cellBorderClass}`.trim()}
            >
              <p className="break-words text-[12px] font-medium leading-4 text-ql-ink-muted">{item.label}</p>
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-ql-control bg-ql-danger-soft px-2.5 py-1.5 text-[12px] leading-4 text-[rgb(var(--ql-danger-ink))]"
              >
                <span className="inline-flex min-w-0 items-start gap-1.5 font-medium">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span className="line-clamp-2" title={errorMsg}>
                    {errorMsg}
                  </span>
                </span>
                {item.onRetry ? (
                  <button
                    type="button"
                    onClick={item.onRetry}
                    className="inline-flex shrink-0 items-center gap-1 rounded-ql-control px-1.5 py-0.5 text-[12px] font-semibold leading-4 underline decoration-current/40 underline-offset-2 hover:bg-ql-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                  >
                    <RotateCw size={12} aria-hidden="true" />
                    <span>{item.retryLabel ?? 'Retry'}</span>
                  </button>
                ) : null}
              </div>
            </div>
          );
        }

        if (item.status === 'inaccessible' || item.status === 'not_applicable') {
          const mutedLabel = item.status === 'inaccessible' ? 'Restricted' : 'N/A';
          return (
            <div
              key={item.id}
              className={`flex min-w-0 flex-col justify-between gap-1.5 bg-ql-surface py-3.5 ps-4 pe-4 ${cellBorderClass}`.trim()}
            >
              <p className="break-words text-[12px] font-medium leading-4 text-ql-ink-muted">{item.label}</p>
              <p className="ql-num text-[20px] font-semibold leading-7 tabular-nums text-ql-ink-subtle">—</p>
              <p className="text-[12px] leading-4 text-ql-ink-muted">{item.sublabel ?? mutedLabel}</p>
            </div>
          );
        }

        const toneClass = VALUE_TONE_CLASSES[item.tone ?? 'default'];
        const valueElement = (
          <p className={`ql-num break-words text-[20px] font-semibold leading-7 tabular-nums ${toneClass}`}>
            {item.value}
          </p>
        );

        return (
          <div
            key={item.id}
            className={`flex min-w-0 flex-col justify-between gap-1.5 bg-ql-surface py-3.5 ps-4 pe-4 ${cellBorderClass}`.trim()}
          >
            <p className="break-words text-[12px] font-medium leading-4 text-ql-ink-muted">{item.label}</p>
            {item.href ? (
              <a
                href={item.href}
                className="rounded-ql-control transition-colors duration-[150ms] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
              >
                {valueElement}
              </a>
            ) : (
              valueElement
            )}
            {item.sublabel ? (
              <p className="break-words text-[12px] leading-4 text-ql-ink-muted">{item.sublabel}</p>
            ) : (
              <span className="h-4" aria-hidden="true" />
            )}
          </div>
        );
      })}
    </section>
  );
}

export default KpiStrip;
