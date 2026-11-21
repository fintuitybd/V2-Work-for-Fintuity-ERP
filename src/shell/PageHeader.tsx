import { Children, Fragment, cloneElement, isValidElement, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export interface PageBreadcrumb {
  label: string;
  href?: string;
}

const STATUS_BADGE_CLASS_RE = /\bql-badge-(?:warning|warn|danger|success|accent)\b/;

function flattenMetaNodes(node: ReactNode, prefix = ''): ReactNode[] {
  const flattened: ReactNode[] = [];
  Children.toArray(node).forEach((child, index) => {
    if (typeof child === 'string' && child.trim() === '') return;
    const childKey = prefix ? `${prefix}.${index}` : `${index}`;
    if (isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment) {
      flattened.push(...flattenMetaNodes(child.props.children, childKey));
    } else if (isValidElement(child) && prefix) {
      flattened.push(cloneElement(child, { key: `${childKey}-${child.key ?? ''}` }));
    } else {
      flattened.push(child);
    }
  });
  return flattened;
}

function isStatusBadgeNode(node: ReactNode): boolean {
  if (!isValidElement<{ className?: unknown }>(node)) return false;
  const className = node.props?.className;
  return typeof className === 'string' && STATUS_BADGE_CLASS_RE.test(className);
}

function filterMetaNodes(meta: ReactNode): ReactNode[] {
  const kept: ReactNode[] = [];
  let extraCount = 0;

  for (const node of flattenMetaNodes(meta)) {
    if (isStatusBadgeNode(node)) {
      kept.push(node);
    } else if (extraCount < 2) {
      extraCount += 1;
      kept.push(node);
    }
  }

  return kept;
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
  const visibleMeta = meta ? filterMetaNodes(meta) : [];

  return (
    <header className="mb-6 border-b border-ql-border/80 pb-5">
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
            <p className="ql-terra-eyebrow mb-2">
              <span className="ql-terra-diamond" aria-hidden="true" />
              <span>{eyebrow}</span>
            </p>
          ) : null}
          <h1 className="text-balance text-[25px] font-semibold leading-[1.12] tracking-[-0.035em] text-ql-ink sm:text-[29px]">
            {title}
          </h1>
          {description ? (
            <p
              title={description}
              className="mt-2 line-clamp-1 max-w-[680px] text-[14px] font-normal leading-[1.55] text-ql-ink-muted"
            >
              {description}
            </p>
          ) : null}
          {visibleMeta.length > 0 ? (
            <div className="mt-3.5 flex flex-wrap items-center gap-2 text-[12.5px] font-medium text-ql-ink-muted">
              {visibleMeta}
            </div>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}

export default PageHeader;
