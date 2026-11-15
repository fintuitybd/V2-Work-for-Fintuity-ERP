import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

export interface PageBreadcrumb {
  label: string;
  href?: string;
}

export function PageHeader({
  title,
  description,
  eyebrow,
  breadcrumbs,
  meta,
  actions,
}: {
  title: ReactNode;
  description?: string;
  eyebrow?: string;
  breadcrumbs?: PageBreadcrumb[];
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-7 border-b border-ql-border/80 pb-6">
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <nav aria-label="Breadcrumb" className="mb-2.5">
          <ol className="flex flex-wrap items-center gap-1 text-[12.5px] font-semibold text-ql-ink-muted">
            {breadcrumbs.map((crumb, index) => {
              const last = index === breadcrumbs.length - 1;
              return (
                <li key={`${crumb.label}-${index}`} className="flex items-center gap-1">
                  {crumb.href && !last ? (
                    crumb.href.startsWith('/') ? (
                      <Link
                        to={crumb.href}
                        className="rounded-ql-control px-1.5 py-0.5 transition-colors hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                      >
                        {crumb.label}
                      </Link>
                    ) : (
                      <a
                        href={crumb.href}
                        className="rounded-ql-control px-1.5 py-0.5 transition-colors hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                      >
                        {crumb.label}
                      </a>
                    )
                  ) : (
                    <span
                      className={last ? 'font-bold text-ql-ink' : undefined}
                      aria-current={last ? 'page' : undefined}
                    >
                      {crumb.label}
                    </span>
                  )}
                  {last ? null : (
                    <ChevronRight size={13} aria-hidden className="text-ql-ink-subtle" />
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          {eyebrow ? (
            <p className="mb-1.5 inline-flex items-center gap-2 text-[12px] font-semibold tracking-tight text-ql-accent">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-ql-accent" aria-hidden="true" />
              <span>{eyebrow}</span>
            </p>
          ) : null}
          <h1 className="text-balance text-[26px] font-bold leading-[1.1] tracking-[-0.035em] text-ql-ink sm:text-[31px]">
            {title}
          </h1>
          {description ? (
            <p className="mt-2 max-w-2xl text-[14.5px] font-normal leading-[1.6] text-ql-ink-muted">
              {description}
            </p>
          ) : null}
          {meta ? (
            <div className="mt-3.5 flex flex-wrap items-center gap-2 text-[12.5px] font-medium text-ql-ink-muted">
              {meta}
            </div>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2.5">{actions}</div> : null}
      </div>
    </header>
  );
}

export default PageHeader;
